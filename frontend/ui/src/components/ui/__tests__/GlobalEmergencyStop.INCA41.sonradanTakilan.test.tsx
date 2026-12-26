// Author: mertaygn, cglrgrkn
/**
 * INC-A-41 (Y672 · B:G5b-4a K-b41, INC-B-30 ile aynı sınıf — YÜKSEK, yayını tıkar · Y221 / A-59 "ACİL DURDUR her zaman görünür").
 * ================================================================================================================================
 * KUSUR: GlobalEmergencyStop'un "STM belirsiz" görünürlüğü BİLEŞEN BAŞI `useStmBelirsiz` kilidinden geliyordu — kilit `useState(false)` ile
 * başlar, ömrü bileşene bağlı. Bobinler sürülürken STM USB'si koparsa (`normalizeStmCoils` → running:false, stm çevrimdışı = durum BİLİNMİYOR)
 * o anda takılı OLMAYAN, SONRADAN takılan GES (HesapMenusu penceresi, Giriş / Karşılama, Kabin pencereleri, ekran değişimi) "hiç çalışma
 * görmedim" sayıp kendini ÇİZMİYORDU — durdurma kontrolü tam en gerekli anda yoktu.
 * DÜZELTME: GES uygulama boyu `useLiveData().donanimBelirsiz`'i de okur (sağlayıcının kilidi — LiveDataProvider uygulama ömrünce yaşar); yerel
 * kilit yanında kalır. GERÇEK LiveDataProvider + WS dizisi (sahte soket).
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockEstop = jest.fn(async (..._a: unknown[]) => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: (...a: unknown[]) => mockEstop(...a),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "t",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "b",
}));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";

const anlik = (stm: string, calisan: boolean) => ({
  type: "snapshot",
  data: {
    stm, gateway: "online", mqtt: "devre_disi",
    activeTreatment: { isActive: false, mode: "Sistem Hazır" },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: calisan && id === 1 })),
    notifications: [],
  },
});
function Kabuk({ goster }: { goster: boolean }) {
  return <LiveDataProvider>{goster ? <GlobalEmergencyStop /> : null}</LiveDataProvider>;
}
async function kur() {
  const u = render(<Kabuk goster={false} />);
  await act(async () => {});
  await act(async () => {
    mockWs.onState?.(true);
  });
  return u;
}
const gonder = async (m: unknown) => {
  await act(async () => {
    mockWs.onMessage?.(m);
  });
};

beforeEach(() => {
  mockEstop.mockClear();
});

describe("INC-A-41 — STM koptuktan SONRA takılan ACİL DURDUR görünür ve basılabilir", () => {
  it("KRİTİK SIRA: bobin sürülür → STM kopar (durum bilinmiyor) → SONRA GES takılır → çubuk GÖRÜNÜR, basış durdurmayı gönderir", async () => {
    const u = await kur();
    await gonder(anlik("online", true)); // bobin 1 sürülüyor (GES henüz takılı DEĞİL)
    await gonder(anlik("offline", false)); // USB koptu: running:false = BİLİNMİYOR
    u.rerender(<Kabuk goster />);
    await act(async () => {});
    expect(u.queryByTestId("acil-durdur-cubugu")).not.toBeNull();
    await act(async () => {
      fireEvent.press(u.getByLabelText("Acil durdur"));
    });
    expect(mockEstop).toHaveBeenCalledTimes(1);
  });

  it("KARŞIT: STM sonra çevrimiçi olup 'durdu' derse sonradan takılan GES de kalkar", async () => {
    const u = await kur();
    await gonder(anlik("online", true));
    await gonder(anlik("offline", false));
    await gonder(anlik("online", false));
    u.rerender(<Kabuk goster />);
    await act(async () => {});
    expect(u.queryByTestId("acil-durdur-cubugu")).toBeNull();
  });

  it("KARŞIT: hiç çalışma görülmeden STM çevrimdışı (donanımsız / demo makine) → gürültü yok", async () => {
    const u = await kur();
    await gonder(anlik("offline", false));
    u.rerender(<Kabuk goster />);
    await act(async () => {});
    expect(u.queryByTestId("acil-durdur-cubugu")).toBeNull();
  });
});
