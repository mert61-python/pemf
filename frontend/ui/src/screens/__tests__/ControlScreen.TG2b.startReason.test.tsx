// Author: mertaygn, cglrgrkn
/**
 * Onaylı tasarım s. 20, 83, 144 (Y771–Y780) — "Siz seçene kadar başlatma düğmesi kapalıdır ve nedeni üstünde yazar." Hazır ayarda hasta ya da
 * hedef eksikken "Otomatik Seansı Başlat" pasif; nedeni düğmenin üstünde, basınca son kayıtlar açılır (UX-031'in hızlı seçimi). GERÇEK:
 * ControlScreen + hızlı seçim. SAHTE: ağ, seans kancası, bağlamlar.
 */
const mockMemory = { current: { sekme: "automatic" } };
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
  apiGet: jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? /* INC-A-53 (3): hızlı seçim sayfalı ister */ { data: ["Pamuk", "Boncuk", "Zeytin", "Duman"].map((name, i) => ({ id: `h${i}`, name })) } : null)),
  apiPost: jest.fn(async () => ({ status: "success", parameters: { freq: 87, duty: 47, duration: 30, intensity: 1, source: "literature_exact" } })),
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
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: mockHasta, setSelectedPatient: mockSec, kontrolHafizasi: mockMemory }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

const WIDE = { width: 1440, height: 900, scale: 1, fontScale: 1 };
const PHONE = { width: 390, height: 844, scale: 1, fontScale: 1 };
const windowSize = (size: typeof WIDE) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue(size);
const open = async () => {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
};
type Screen = Awaited<ReturnType<typeof open>>;
const press = async (u: Screen, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const startDisabled = (u: Screen) => u.getByTestId("kontrol-otomatik-baslat").props.accessibilityState.disabled;

beforeEach(() => {
  mockHasta = null;
  mockMode = "veterinarian";
  mockMemory.current = { sekme: "automatic" };
  windowSize(PHONE);
  mockSec.mockClear();
  mockStart.mockClear();
  mockAlert.mockClear();
});

describe("Hazır ayar: başlatma kapalı ve nedeni üstünde", () => {
  it("hasta seçilmeden düğme kapalı; neden basılınca son kayıtlar açılır, seçince kalkar ve başlatma kendiliğinden yapılmaz", async () => {
    const u = await open();
    await press(u, "kontrol-hedef-0");
    expect(startDisabled(u)).toBe(true);
    expect(u.getByTestId("kontrol-once-hasta")).toHaveTextContent("Önce hasta seçin.");
    expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
    await press(u, "kontrol-once-hasta");
    expect(u.getAllByLabelText(/^Seç: /)).toHaveLength(3);
    await act(async () => { fireEvent.press(u.getByLabelText("Seç: Pamuk")); });
    u.rerender(<ControlScreen />);
    expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
    expect(u.queryByTestId("kontrol-once-hasta")).toBeNull();
    expect(startDisabled(u)).toBe(false);
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockAlert).not.toHaveBeenCalled();
    await press(u, "kontrol-otomatik-baslat");
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it("ikisi de eksikken telefonda tek cümle; hasta seçilince neden hedefe döner, hedef seçilince kalkar", async () => {
    const u = await open();
    expect(startDisabled(u)).toBe(true);
    expect(u.getByTestId("kontrol-once-hasta")).toHaveTextContent("Önce hasta ve seans hedefi seçin.");
    expect(u.queryByTestId("kontrol-once-hedef")).toBeNull();
    mockHasta = { id: "h9", name: "Tarçın" };
    u.rerender(<ControlScreen />);
    expect(u.getByTestId("kontrol-once-hedef")).toHaveTextContent("Önce seans hedefini seçin. Doz, seçtiğiniz hedefe göre gelir.");
    expect(startDisabled(u)).toBe(true);
    await press(u, "kontrol-hedef-0");
    expect(u.queryByTestId("kontrol-once-hedef")).toBeNull();
    expect(startDisabled(u)).toBe(false);
  });

  it.each([
    ["researcher", "Önce örnek ve seans hedefi seçin.", "Önce örnek seçin."],
    ["pet_owner", "Önce hayvanınızı ve seans hedefini seçin.", "Önce hayvanınızı seçin."],
  ])("%s profilinin kendi sözcüğüyle", async (mode, both, one) => {
    mockMode = mode;
    const u = await open();
    expect(u.getByTestId("kontrol-once-hasta")).toHaveTextContent(both);
    await press(u, "kontrol-hedef-0");
    expect(u.getByTestId("kontrol-once-hasta")).toHaveTextContent(one);
  });

  it("genişte 'Başlatmadan önce' paneli ne olacağını özetler: önce seçilmedi / —, sonra ad, hedef, doz ve bobinler", async () => {
    windowSize(WIDE);
    const u = await open();
    const row = (id: string) => u.getByTestId(`kontrol-ozet-${id}`);
    expect(row("hasta")).toHaveTextContent("Hastaseçilmedi");
    expect(row("hedef")).toHaveTextContent("Hedefseçilmedi");
    expect(row("doz")).toHaveTextContent("Doz—");
    expect(row("bobin")).toHaveTextContent("Bobin1–7");
    expect(u.getByTestId("kontrol-once-hasta")).toHaveTextContent("Önce hasta seçin."); // hedefin nedeni kutuların altında yazar
    expect(u.getByTestId("kontrol-hedef-ipucu")).toHaveTextContent("Önce seans hedefini seçin. Doz, seçtiğiniz hedefe göre gelir.");
    expect(u.getByLabelText("Frekans (Hz)").props.editable).toBe(false);
    mockHasta = { id: "h9", name: "Tarçın" };
    await press(u, "kontrol-hedef-0");
    expect(row("hasta")).toHaveTextContent("HastaTarçın");
    expect(row("hedef")).toHaveTextContent("HedefDoku İyileşmesi");
    expect(row("doz")).toHaveTextContent("Doz87 Hz · duty %47 · 30 dk");
    expect(u.queryByTestId("kontrol-hedef-ipucu")).toBeNull();
    expect(u.getByLabelText("Frekans (Hz)").props.editable).toBe(true);
    for (const id of [2, 4, 5, 6, 7]) await act(async () => { fireEvent.press(u.getByLabelText(`Bobin ${id}, seçili, çevrimiçi`)); });
    expect(row("bobin")).toHaveTextContent("Bobin1, 3");
    for (const id of [1, 3]) await act(async () => { fireEvent.press(u.getByLabelText(`Bobin ${id}, seçili, çevrimiçi`)); });
    expect(row("bobin")).toHaveTextContent("Bobinseçilmedi");
  });

  it("KARŞIT: Manuel'de Başlat açık kalır; hasta yokken basınca uyarı ve hızlı seçim (UX-031 AYNEN)", async () => {
    mockMemory.current = { sekme: "manual" };
    const u = await open();
    expect(u.queryByTestId("kontrol-once-hasta")).toBeNull();
    await press(u, "kontrol-toplu-baslat");
    expect(mockAlert.mock.calls[0]?.[0]).toBe("Hasta seçilmedi");
    expect(u.queryByTestId("kontrol-hasta-hizli")).not.toBeNull();
    expect(mockStart).not.toHaveBeenCalled();
  });
});
