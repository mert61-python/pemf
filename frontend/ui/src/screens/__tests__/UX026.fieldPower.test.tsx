// Author: mertaygn, cglrgrkn
/**
 * UX-026 (Y562, LİSTE-243-TAMAM) — aynı reçete değeri Geçmiş'te "Yoğunluk (kayıt)", Seans Detayı'nda "Şiddet (kayıt)" diye İKİ adla ve
 * "1.22 mT" (nokta) yazılıyordu; Ana Ekran / Kontrol aynı türden sayıyı "1,22 mT" (Y306 virgül) gösteriyor. Öneri (sahip onaylı):
 * TEK ad "Alan şiddeti (kayıt)" (EN "Field strength (recorded)", terim sözlüğü "alan şiddet" ↔ "field strength") + Türkçede ondalık virgül.
 * Kapsam: D'nin ekranları — Geçmiş kartı + Seans Detayı bobin tablosu (reçete + ölçülen + kabin satırı). "(kayıt)" ayrımı (D1.89) KALIR.
 * Göz bulgusu R2-20: Seans ve Ana Ekran da aynı adı söyler (eskiden «YOĞUNLUK (kayıt)»).
 * Veri: GERÇEK uçlardan üretilen `__fixtures__/recordView.D189.json` (reçete 1,5 mT · bobin 1 ölçülen 0,8 mT).
 * ⚠️ MUTASYON: iki addan biri geri gelirse ya da ondalık yeniden noktaya dönerse KIRMIZI.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  apiDelete: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, render, waitFor, within } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { setWindow } from "@/components/domain/__tests__/windowSize";

beforeAll(() => setWindow(1280)); // tam tablo geniş pencerede

const F: any = require("./__fixtures__/recordView.D189.json");
const depo = { setItem: async () => undefined };

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => {
    if (yol.startsWith("/history/?")) return [F.listeOgesi];
    if (/^\/history\/\d+\/details/.test(yol)) return F.detay;
    return fb ?? null;
  });
});
afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function gecmis() {
  const u = render(
    <LiveDataProvider>
      <TreatmentHistoryScreen />
    </LiveDataProvider>
  );
  await waitFor(() => expect(u.queryByText(/mT$/)).not.toBeNull());
  return u;
}
async function detay() {
  const u = render(<SessionDetailModal visible sessionId={1} onClose={() => {}} />);
  await waitFor(() => expect(u.queryByTestId("seans-bobin-satiri-1")).not.toBeNull());
  return u;
}

describe("UX-026 — TR: tek ad + ondalık virgül", () => {
  it("KRİTİK: Geçmiş satırı 'alan şiddeti (kayıt) 1,5 mT' ('Yoğunluk (kayıt)' / nokta YOK; SHP-10 değer özeti)", async () => {
    const u = await gecmis();
    expect(u.queryByText(/alan şiddeti \(kayıt\) 1,5 mT/)).not.toBeNull();
    expect(u.queryByText(/Yoğunluk \(kayıt\)/)).toBeNull();
    expect(u.queryByText(/1\.5 mT/)).toBeNull();
  });

  it("KRİTİK: Seans Detayı aynı ad · reçete '1,5 mT' · ölçülen '0,80 mT' ('Şiddet (kayıt)' YOK)", async () => {
    const u = await detay();
    expect(u.queryByText("Alan şiddeti (kayıt)")).not.toBeNull();
    expect(u.queryByText("Şiddet (kayıt)")).toBeNull();
    expect(within(u.getByTestId("seans-bobin-satiri-1")).queryByText("1,5 mT")).not.toBeNull();
    expect(u.getByTestId("seans-bobin-olculen-alan-1").props.children).toBe("0,80 mT");
    expect(u.getByTestId("seans-bobin-olculen-alan-2").props.children).toBe("—"); // ölçmeyen bobin uydurulmaz (D1.89)
  });

  it("aynı satırdaki sıcaklık da dile göre ondalık ('30,5' · ölçülmeyen '—')", async () => {
    const d = JSON.parse(JSON.stringify(F.detay));
    d.coil_runs[0].summary = { ...(d.coil_runs[0].summary ?? {}), temp_avg: 30.5, temp_max: 31.25 };
    mockApiGet.mockImplementation(async (yol: string, fb: unknown) => (/^\/history\/\d+\/details/.test(yol) ? d : fb ?? null));
    const u = await detay();
    const satir = within(u.getByTestId(`seans-bobin-satiri-${d.coil_runs[0].coil_id}`));
    expect(satir.queryByText("30,5")).not.toBeNull();
    expect(satir.queryByText("31,3")).not.toBeNull();
    expect(satir.queryByText("30.5")).toBeNull();
  });

  it("KARŞIT: reçetesiz kayıt '0 mT' DEĞİL '—' (D1.89 anlamı korunur)", async () => {
    mockApiGet.mockImplementation(async (yol: string, fb: unknown) =>
      yol.startsWith("/history/?") ? [{ ...F.listeOgesi, intensity_mt: null }] : fb ?? null
    );
    const u = render(
      <LiveDataProvider>
        <TreatmentHistoryScreen />
      </LiveDataProvider>
    );
    await waitFor(() => expect(u.queryAllByLabelText(/^Seans detayını aç/).length).toBeGreaterThan(0));
    expect(u.queryByText(/0 mT/)).toBeNull(); // SHP-10: reçetesiz seansta mT parçası hiç yazılmaz
    expect(u.queryByText(/alan şiddeti/)).toBeNull();
  });
});

describe("UX-026 — EN: aynı ad, nokta", () => {
  it("KRİTİK: 'Field strength (recorded)' her iki görünümde; '1.5 mT' / '0.80 mT'", async () => {
    await act(async () => {
      await dilSec("en", depo);
    });
    const g = await gecmis();
    expect(g.queryByText(/field strength \(recorded\) 1\.5 mT/)).not.toBeNull();
    g.unmount();
    const d = await detay();
    expect(d.queryByText("Field strength (recorded)")).not.toBeNull();
    expect(d.getByTestId("seans-bobin-olculen-alan-1").props.children).toBe("0.80 mT");
  });
});
