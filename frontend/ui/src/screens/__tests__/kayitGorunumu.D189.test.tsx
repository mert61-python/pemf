// Author: mertaygn, cglrgrkn
/**
 * D1.89 · B-6.27 (+ İNCELEME-2 §10 #5 · İG-6.47 sınıfı) — reçete yoğunluğu "(kayıt)" etiketiyle, koşunun ÖLÇÜLEN alanı ayrı;
 * AI Pro'nun bobin 1 duty'si "mT" diye GÖSTERİLMEZ.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (06 §B-6.27, 06-2 §2; 1.9.50'de VAR): Geçmiş "Yoğunluk 1.5 mT", Seans Detayı "Şiddet 1.5 mT", Ana Ekran
 * "Yoğunluk 1.5 mT" — etiketsiz reçete; hekim cihazın uyguladığı alan sanıyordu (reçete STM/ESP'ye GÖNDERİLMEZ). Hiçbir
 * ekran koşunun ölçülen alanını (`summary.field_avg`) göstermiyordu. AI Pro'da Ana Ekran bobin 1 duty'sini "%30" yerine
 * "30 mT" gösteriyordu. Reçetesiz kayıt "0 mT" yazıyordu.
 *
 * Veri ELLE YAZILMADI: `__fixtures__/kayitGorunumu.D189.json` GERÇEK uçlardan üretilir (bayatlık kapısı
 * `backend/server/tests/test_D189_kayit_gorunumu_RECETE_kayit_OLCULEN_ayri.py`): reçete 1,5 mT; bobin 1 alanı 0,8 mT ölçer, bobin 2 ÖLÇMEZ
 * (özet `field_avg: null`). GERÇEK: `TreatmentHistoryScreen`, `SessionDetailModal`, `DashboardScreen` + `LiveDataProvider`.
 * ⚠️ MUTASYON: herhangi bir görünümde "(kayıt)" etiketi kalkarsa, `field_avg` okunmazsa, ölçülmeyen alan 0 gösterilirse ya da
 * AI Pro duty'si yeniden mT okunursa KIRMIZI. Etiket render çıktısında aranır (yorumda değil).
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
    // UX-098 (G5b): Ana Ekran da Kontrol gibi WS'te sonradan beliren seansı BENİMSER — sahte kanca arayüzü tamamlandı (seans kartı bu süitte konu değil).
    benimse: jest.fn(),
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
import { LiveDataProvider } from "@/context/LiveDataContext";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { setWindow } from "@/components/domain/__tests__/windowSize";

beforeAll(() => setWindow(1280)); // tam tablo geniş pencerede

const F: any = require("./__fixtures__/kayitGorunumu.D189.json");

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockImplementation(async (yol: string, fb: unknown) => {
    if (yol.startsWith("/history/?")) return [F.listeOgesi];
    if (/^\/history\/\d+\/details/.test(yol)) return F.detay;
    return fb ?? null;
  });
});

async function anaEkran(at: any) {
  const u = render(
    <LiveDataProvider>
      <DashboardScreen />
    </LiveDataProvider>
  );
  await act(async () => {});
  await act(async () => {
    mockWs.onState?.(true);
  });
  await act(async () => {
    mockWs.onMessage?.({
      type: "snapshot",
      data: {
        stm: "online", gateway: "online", mqtt: "devre_disi", activeTreatment: at, notifications: [],
        coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: id <= 2 })),
      },
    });
  });
  return u;
}

/** Durum kartındaki "ad — değer" satırları; ad ile değer aynı satırda, BİRLİKTE okunur. */
const olcumler = (u: ReturnType<typeof render>) => {
  const y = within(u.getByTestId("ana-olcumler")).getAllByText(/./).map((x) => x.props.children as string);
  return y.filter((_, i) => i % 2 === 0).map((ad, i) => `${ad}: ${y[2 * i + 1]}`);
};

describe("D1.89 — Ana Ekran (GERÇEK LiveDataProvider)", () => {
  it("KRİTİK: elle seansta ölçüm varken ÖLÇÜLEN gösterilir ve etiketi '(ölçülen)'", async () => {
    const u = await anaEkran(F.canliElle);
    expect(olcumler(u)).toContain("Yoğunluk (ölçülen): 0,80 mT"); // Y306: TR virgül
  });

  it("KRİTİK: ölçüm henüz yokken reçete '(kayıt)' etiketiyle (etiketsiz 'Yoğunluk' YOK)", async () => {
    // Seans başlarken backend ölçümü SIFIRLAR (`measuredIntensityMt: null`) — ilk telemetriden önceki gerçek hâl.
    const u = await anaEkran({ ...F.canliElle, measuredIntensityMt: null, measuredPeakMt: null });
    expect(olcumler(u)).toContain("Yoğunluk (kayıt): 1,5 mT"); // INC-D-2 (Y306): TR ondalık virgül
    expect(olcumler(u).filter((x) => x.startsWith("Yoğunluk: "))).toEqual([]);
  });

  it("KRİTİK: AI Pro'da bobin 1 duty'si 'mT' DEĞİL — '%' ve duty etiketiyle", async () => {
    const duty = F.canliAiPro.dutyTemsilYuzde;
    expect(typeof duty).toBe("number"); // aparat: gerçek /frame duty temsilini yazdı
    const u = await anaEkran(F.canliAiPro);
    expect(olcumler(u).filter((x) => x.endsWith(`: ${duty} mT`))).toEqual([]);
    expect(olcumler(u)).toContain(`Duty (AI planı, bobin 1): %${duty}`);
  });

  it("KRİTİK ODD K-11: AI Pro ODAK seansında Ana Ekran etiketi 'ODAK dozu (hedef)' + doz · bobin sayısı (duty etiketi DEĞİL)", async () => {
    // Backend ODAK seansında `odakDozMt` / `odakBobinSayisi` doldurur; aparattaki gerçek AI Pro yanıtı ODAK dışı (ikisi null).
    expect(F.canliAiPro.odakDozMt).toBeNull();
    const u = await anaEkran({ ...F.canliAiPro, odakDozMt: 0.6, odakBobinSayisi: 7 });
    expect(olcumler(u)).toContain("ODAK dozu (hedef): 0,60 mT · 7 bobin"); // Y306: TR virgül
    expect(olcumler(u).filter((x) => x.startsWith("Duty (AI planı, bobin 1)"))).toEqual([]);
    // Ana Ekran KÜÇÜK etiket tablosunu okur; büyük harfli seans kartı etiketi burada görünmez.
    expect(olcumler(u).filter((x) => x.startsWith("ODAK DOZU"))).toEqual([]);
  });
});

describe("D1.89 — Tedavi Geçmişi (GERÇEK TreatmentHistoryScreen)", () => {
  it("KRİTİK: reçete '(kayıt)' etiketiyle gösterilir", async () => {
    const u = render(
      <LiveDataProvider>
        <TreatmentHistoryScreen />
      </LiveDataProvider>
    );
    // UX-026 (Y562): Geçmiş ile Seans Detayı TEK ad "alan şiddeti (kayıt)" + TR ondalık virgül ("(kayıt)" ayrımı aynen); SHP-10: satırın
    // değer özetinde ("Manuel · 10 Hz · alan şiddeti (kayıt) 1,5 mT").
    await waitFor(() => expect(u.queryByText(/alan şiddeti \(kayıt\) 1,5 mT/)).not.toBeNull());
  });

  it("KARŞIT: reçetesiz kayıt '0 mT' DEĞİL — SHP-10: boş alan YAZILMAZ (özette mT parçası yok)", async () => {
    mockApiGet.mockImplementation(async (yol: string, fb: unknown) =>
      yol.startsWith("/history/?") ? [{ ...F.listeOgesi, intensity_mt: null }] : fb ?? null
    );
    const u = render(
      <LiveDataProvider>
        <TreatmentHistoryScreen />
      </LiveDataProvider>
    );
    await waitFor(() => expect(u.queryAllByLabelText(/^Seans detayını aç/).length).toBeGreaterThan(0));
    expect(u.queryByText(/0 mT/)).toBeNull();
    expect(u.queryByText(/alan şiddeti/)).toBeNull();
  });
});

describe("D1.89 — Seans Detayı (GERÇEK SessionDetailModal)", () => {
  async function detay() {
    const u = render(<SessionDetailModal visible sessionId={1} onClose={() => {}} />);
    await waitFor(() => expect(u.queryByTestId("seans-bobin-satiri-1")).not.toBeNull());
    return u;
  }

  it("KRİTİK: reçete sütunu '(kayıt)', koşunun ölçülen alanı ayrı sütunda (bobin 1: 0,80 mT)", async () => {
    const u = await detay();
    expect(u.queryByText("Alan şiddeti (kayıt)")).not.toBeNull(); // UX-026: Geçmiş ile tek ad
    expect(u.queryByText("Alan (ölçülen)")).not.toBeNull();
    const satir1 = within(u.getByTestId("seans-bobin-satiri-1"));
    expect(satir1.queryByText("1,5 mT")).not.toBeNull();
    expect(u.getByTestId("seans-bobin-olculen-alan-1").props.children).toBe("0,80 mT");
  });

  it("KARŞIT: alanı ÖLÇMEYEN bobin 2 '0.00 mT' DEĞİL '—' (backend özeti null)", async () => {
    expect(F.detay.coil_runs.find((k: any) => k.coil_id === 2).summary.field_avg).toBeNull(); // aparat
    const u = await detay();
    expect(u.getByTestId("seans-bobin-olculen-alan-2").props.children).toBe("—");
  });

  it("KRİTİK D1.69 (Y6): dakika satırlarında sıcaklık ÖLÇÜLMEDİ (null) → grafik yerine 'sensör verisi yok' (0 °C çizgisi YOK)", async () => {
    // aparat: GERÇEK yanıt — bobin A yalnız alan, B yalnız akım ölçtü; sıcaklık hiç ölçülmedi (Y6: NULL, 0.0 DEĞİL).
    expect(F.detay.sensor_samples.length).toBeGreaterThan(0);
    expect(F.detay.sensor_samples.every((s: any) => s.temperature_c === null)).toBe(true);
    const u = await detay();
    // D6.24 (B-6.11): bölüm SICAKLIK grafiği — alan / akım örneği olan seansta "sensör verisi yok" da yanlıştı; metin sıcaklığı söyler.
    expect(u.queryByText(/Bu seansta sıcaklık ölçümü yok/)).not.toBeNull();
  });
});
