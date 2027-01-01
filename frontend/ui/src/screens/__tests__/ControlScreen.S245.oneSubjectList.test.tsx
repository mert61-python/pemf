// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 büyük deneme (Y02): üstteki «Hasta seçin» listesi açıkken Başlat'a basınca düğmenin üstünde son kayıtların listesi de açılıyor, aynı
 * kayıt iki listede birden duruyordu. KURAL: aynı anda tek liste, son açılan kalır (iki yönde). Üstteki kapanınca içerik yukarı kaydığı için alttaki
 * ekranın dışında kalıyorsa sayfa ona gider. Değişmeyenler: uyarı, seçim, başlatmanın kendiliğinden yapılmaması.
 * GERÇEK: Kontrol ekranı, hasta kapısı, iki liste. SAHTE: ağ, bağlamlar, donanım panelleri.
 */
let mockHasta: { id: string; name: string } | null = null;
const mockSec = jest.fn((h: { id: string; name: string } | null) => { mockHasta = h; });
const mockStart = jest.fn(async () => true);
const mockAlert = jest.fn();
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, startSession: mockStart, stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? { total: 2, data: ["Pamuk", "Boncuk"].map((name, i) => ({ id: `h${i}`, name })) } : null)),
  apiPost: jest.fn(async () => null),
  platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, running: false, connected: true, stm32Driven: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1 })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: mockHasta, setSelectedPatient: mockSec, kontrolHafizasi: { current: {} } }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ScrollToProvider } from "@/context/ScrollToContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const mockKaydir = jest.fn();
const ekran = () => <ScrollToProvider value={mockKaydir}><ControlScreen /></ScrollToProvider>;
type U = ReturnType<typeof render>;
const bas = async (u: U, dugme: Parameters<typeof fireEvent.press>[0]) => {
  await pause();
  await act(async () => { fireEvent.press(dugme); });
  await act(async () => {});
};
const ustuAc = (u: U) => bas(u, u.getByRole("button", { name: "Hasta seçin" }));
/** [üstteki liste, Başlat'ın üstündeki liste] açık mı; her kayıt ekranda kaç kez. */
const listeler = (u: U) => [u.queryByTestId("hasta-secici-liste") !== null, u.queryByTestId("kontrol-hasta-hizli") !== null];
const kacPamuk = (u: U) => u.queryAllByLabelText("Seç: Pamuk").length;

beforeEach(() => {
  mockHasta = null;
  [mockSec, mockStart, mockAlert].forEach((m) => m.mockClear());
  mockKaydir.mockReset();
});

// Manuel'de Başlat uyarır ve listeyi açar; Hazır ayarda Başlat kapalıdır, nedeni yazan satır açar.
describe.each([
  ["Manuel", async (u: U) => bas(u, u.getByText("Manuel")), (u: U) => bas(u, u.getByTestId("kontrol-toplu-baslat"))],
  ["Hazır ayar", async (u: U) => bas(u, u.getByTestId("kontrol-hedef-0")), (u: U) => bas(u, u.getByTestId("kontrol-once-hasta"))],
])("%s: aynı anda tek hasta listesi", (sekme, hazirla, altiAc) => {
  const ciz = async () => {
    const u = render(ekran());
    await act(async () => {});
    await hazirla(u);
    expect(listeler(u)).toEqual([false, false]);
    return u;
  };

  it("KRİTİK: üstteki açıkken Başlat'ın listesi açılınca üstteki kapanır; tersi de", async () => {
    const u = await ciz();
    await ustuAc(u);
    expect([listeler(u), kacPamuk(u)]).toEqual([[true, false], 1]);
    await altiAc(u);
    expect([listeler(u), kacPamuk(u)]).toEqual([[false, true], 1]);
    await ustuAc(u); // düğme yerinde durur
    expect([listeler(u), kacPamuk(u)]).toEqual([[true, false], 1]);
    await altiAc(u);
    expect([listeler(u), kacPamuk(u)]).toEqual([[false, true], 1]);
    expect(mockAlert.mock.calls.map((c) => c[0])).toEqual(sekme === "Manuel" ? ["Hasta seçilmedi", "Hasta seçilmedi"] : []);
  });

  it("KARŞIT: alttaki kapatılınca üstteki kendiliğinden geri açılmaz; seçim aynı, başlatma yok", async () => {
    const u = await ciz();
    await ustuAc(u);
    await altiAc(u);
    await bas(u, u.getByTestId("kontrol-hasta-hizli-kapat"));
    expect(listeler(u)).toEqual([false, false]);
    await altiAc(u);
    await bas(u, u.getByLabelText("Seç: Pamuk"));
    u.rerender(ekran());
    expect(mockSec).toHaveBeenCalledWith({ id: "h0", name: "Pamuk" });
    expect(listeler(u)).toEqual([false, false]);
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("Başlat'ın listesi ekranın dışında kaldıysa sayfa ona gider: açılınca ve kayıtlar gelince", async () => {
    const u = await ciz();
    await ustuAc(u);
    mockKaydir.mockClear(); // üstteki listenin kendi istekleri: PatientGate.GOZ_R2_13
    const ustuAcikken: boolean[] = [];
    mockKaydir.mockImplementation(() => { ustuAcikken.push(listeler(u)[0]); });
    await altiAc(u);
    expect(mockKaydir.mock.calls).toEqual(Array(2).fill([expect.anything(), { ifHidden: true }]));
    expect(ustuAcikken).toEqual([false, false]); // yeri, üstteki kalktıktan sonra ölçülür
  });
});
