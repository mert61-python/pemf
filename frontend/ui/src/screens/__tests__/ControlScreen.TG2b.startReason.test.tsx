// Author: mertaygn, cglrgrkn
/**
 * Onaylı tasarım s. 19–23, 83, 144, 161 (Y771–Y780) — "Siz seçene kadar başlatma düğmesi kapalıdır ve nedeni üstünde yazar." Hazır ayarda hasta ya da
 * hedef eksikken "Otomatik Seansı Başlat" pasif; nedeni düğmenin üstünde, basınca son kayıtlar açılır (UX-031'in hızlı seçimi). GERÇEK:
 * ControlScreen + hızlı seçim. SAHTE: ağ, seans kancası, bağlamlar.
 */
const mockMemory = { current: { sekme: "automatic" } };
let mockHasta: { id: string; name: string } | null = null;
const mockSec = jest.fn((h: { id: string; name: string } | null) => { mockHasta = h; });
const mockStart = jest.fn(async () => true);
const mockAlert = jest.fn();
let mockSession: object = {};
let mockRecord: object | null = null;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, startSession: mockStart, stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null, ...mockSession,
  }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/history/7/details" ? mockRecord : yol.split("?")[0] === "/patients" ? /* INC-A-53 (3): hızlı seçim sayfalı ister */ { data: ["Pamuk", "Boncuk", "Zeytin", "Duman"].map((name, i) => ({ id: `h${i}`, name })) } : null)),
  apiPost: jest.fn(async () => ({ status: "success", parameters: { freq: 87, duty: 47, duration: 30, intensity: 1, source: "literature_exact" } })),
  platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockHaveRealData = true;
const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, running: false, connected: true, stm32Driven: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1 })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: mockHaveRealData, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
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
const mockCard = jest.fn((_p: { cabin?: object }) => null);
const mockRow = jest.fn((_p: { layout?: string }) => null);
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: (p: object) => mockCard(p) }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: (p: object) => mockRow(p), CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause, textOf } from "./controlScreenKit";

const WIDE = { width: 1440, height: 900, scale: 1, fontScale: 1 };
const PHONE = { width: 390, height: 844, scale: 1, fontScale: 1 };
const windowSize = (size: typeof WIDE) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue(size);
const open = async () => {
  const u = render(<ControlScreen />);
  await pause();
  return u;
};
type Screen = Awaited<ReturnType<typeof open>>;
const press = async (u: Screen, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const startDisabled = (u: Screen) => u.getByTestId("kontrol-otomatik-baslat").props.accessibilityState.disabled;

beforeEach(() => {
  mockHaveRealData = true;
  mockHasta = null;
  mockMode = "veterinarian";
  mockSession = {};
  mockCard.mockClear();
  mockRow.mockClear();
  mockMemory.current = { sekme: "automatic" };
  windowSize(PHONE);
  mockSec.mockClear();
  mockStart.mockClear();
  mockAlert.mockClear();
  mockSnap.stm = "online";
});

describe("Sekmeler ve altındaki ilk içerik", () => {
  const before = (u: Screen, a: string, b: string) => {
    const text = JSON.stringify(u.toJSON());
    return text.indexOf(`"testID":"${a}"`) < text.indexOf(`"testID":"${b}"`);
  };

  it("KRİTİK: yazı büyütülmüş telefonda hedefler alt alta durur, uzun ad düğmesinden taşmaz; bilgisayarda ve normal yazıda yan yana", async () => {
    const whole = async (size: typeof WIDE) => {
      windowSize(size);
      const u = await open();
      const basis = StyleSheet.flatten(u.getByTestId("kontrol-hedef-0").props.style).flexBasis;
      u.unmount();
      return basis === "100%";
    };
    expect([await whole(PHONE), await whole({ ...PHONE, fontScale: 2 }), await whole({ ...WIDE, fontScale: 2 })]).toEqual([false, true, false]);
  });

  it("KRİTİK: telefonda Manuel'de sekmeler 'Toplu Uygulama'nın ÜSTÜNDE kalır; hedeflerin başlığı yalnız sesli okumada", async () => {
    const u = await open();
    expect(u.queryByText("Seans Hedefi")).toBeNull();
    expect(u.getByLabelText("Seans Hedefi")).toBeTruthy();
    await press(u, "kontrol-sekme-manual");
    expect([before(u, "kontrol-sekmeler", "kontrol-sutunlar-side"), before(u, "kontrol-sutunlar-side", "kontrol-sekmeler")]).toEqual([true, false]);
  });

  it("bilgisayarda hedeflerin başlığı yazar", async () => {
    windowSize(WIDE);
    const u = await open();
    expect(u.getByText("Seans Hedefi")).toBeTruthy();
    expect(u.queryByLabelText("Seans Hedefi")).toBeNull();
  });

  it.each([
    ["researcher", "Deney Hedefi", "Otomatik Deneyi Başlat", "Önce deney hedefini seçin.", /seans/i],
    ["veterinarian", "Seans Hedefi", "Otomatik Seansı Başlat", "Önce seans hedefini seçin.", /deney/i],
  ])("KRİTİK (Y861 · %s): ekran kendi işini profilin sözüyle anlatır; öteki profilin sözü hiçbir sekmede yok", async (mode, goal, start, reason, other) => {
    mockMode = mode;
    mockHasta = { id: "h0", name: "Pamuk" };
    windowSize(WIDE);
    const u = await open();
    await press(u, "kontrol-sekme-automatic");
    expect([u.getByText(goal), u.getByText(start), u.getByText(reason)]).toHaveLength(3);
    expect(u.queryAllByText(other).map(textOf)).toEqual([]);
    await press(u, "kontrol-sekme-manual");
    expect(u.queryAllByText(other).map(textOf)).toEqual([]);
  });
});

describe("Alçak pencere (yan telefon, s. 161)", () => {
  const LANDSCAPE = { width: 844, height: 390, scale: 1, fontScale: 1 };
  const side = (u: Screen) => u.queryByTestId("kontrol-sutunlar-side");
  const row = (u: Screen) => (StyleSheet.flatten(u.getByTestId("kontrol-sutunlar").props.style) as { flexDirection?: string }).flexDirection;

  it("KRİTİK: solda hedefler ve bobinler, sağda doz ile Başlat; düğme bir kez çizilir", async () => {
    windowSize(LANDSCAPE);
    const u = await open();
    expect(row(u)).toBe("row");
    const right = within(u.getByTestId("kontrol-doz-sutunu"));
    expect(right.getByTestId("kontrol-otomatik-baslat")).toBeTruthy();
    expect(right.getByLabelText("Frekans (Hz)")).toBeTruthy();
    expect(right.queryByTestId("kontrol-hedef-0")).toBeNull();
    expect(u.getAllByTestId("kontrol-otomatik-baslat")).toHaveLength(1);
    expect(u.getAllByLabelText("Frekans (Hz)")).toHaveLength(1);
    expect(u.getAllByTestId("kontrol-ozet")).toHaveLength(1);
  });

  it("KRİTİK: telefon çevrilince yazılan doz ve seçilen hedef kalır", async () => {
    mockHasta = { id: "h9", name: "Tarçın" };
    const u = await open();
    await press(u, "kontrol-hedef-0");
    await act(async () => { fireEvent.changeText(u.getByLabelText("Süre (dk)"), "12"); });
    for (const size of [LANDSCAPE, PHONE]) {
      windowSize(size);
      u.rerender(<ControlScreen />);
      expect([u.getByLabelText("Süre (dk)").props.value, u.getByTestId("kontrol-hedef-0").props.accessibilityState.selected, startDisabled(u)]).toEqual(["12", true, false]);
    }
  });

  it("Manuel'de toplu değerler sağda, kabin çizimi yok; seans sürerken bobinler kartın altında tek sütun", async () => {
    windowSize(LANDSCAPE);
    const u = await open();
    await press(u, "kontrol-sekme-manual");
    expect(within(side(u)!).getByTestId("kontrol-toplu-baslat")).toBeTruthy();
    expect(u.queryAllByTestId(/^cabin-/)).toHaveLength(0);
    u.unmount();
    mockMemory.current = { sekme: "automatic" };
    mockSession = { isActive: true, elapsedSec: 5, remainingSec: 595, treatment: { isActive: true, mode: "Otomatik", frequencyHz: 87, intensityMt: 1, elapsedSec: 5, durationSec: 600, remainingMin: 10 } };
    const running = await open();
    expect(side(running)).toBeNull();
    expect(running.getAllByTestId("coil-table")).toHaveLength(1);
  });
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
    await pause();
    await act(async () => { fireEvent.press(u.getByLabelText("Seç: Pamuk")); });
    u.rerender(<ControlScreen />);
    await pause();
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
    await pause();
    expect(u.getByTestId("kontrol-once-hedef")).toHaveTextContent("Önce seans hedefini seçin. Doz, seçtiğiniz hedefe göre gelir.");
    expect(startDisabled(u)).toBe(true);
    await press(u, "kontrol-hedef-0");
    expect(u.queryByTestId("kontrol-once-hedef")).toBeNull();
    expect(startDisabled(u)).toBe(false);
  });

  it("doz kutuları başlık iki satıra inse de aynı hizada (s. 175); hata yazısı varken üstten hizalı kalır", async () => {
    const u = await open();
    await press(u, "kontrol-hedef-0");
    const level = () => (StyleSheet.flatten(u.getByTestId("kontrol-doz-kutulari").props.style) as { alignItems?: string }).alignItems;
    expect(level()).toBe("flex-end");
    await act(async () => { fireEvent.changeText(u.getByLabelText("Süre (dk)"), "0"); });
    expect([u.queryByTestId("kontrol-kutu-hatasi"), level()]).toEqual([expect.anything(), undefined]);
  });

  it("özet kutulardaki sayıyı aynı yazar: ondalık süre de virgüllü (gezgin, tohum 2: «7.83 dk»)", async () => {
    const u = await open();
    await press(u, "kontrol-hedef-0");
    for (const label of ["Frekans (Hz)", "Duty (%)", "Süre (dk)"]) {
      await act(async () => { fireEvent.changeText(u.getByLabelText(label), "7,83"); });
    }
    expect(u.getByTestId("kontrol-ozet-doz")).toHaveTextContent(/7,83 Hz · duty %7,83 · 7,83 dk/);
  });

  it.each([
    ["researcher", "Önce örnek ve deney hedefi seçin.", "Önce örnek seçin."],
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
    u.rerender(<ControlScreen />);
    await pause();
    expect(u.getByTestId("kontrol-once-hedef")).toHaveTextContent("Önce seans hedefini seçin."); // aynı cümle iki kez yazmaz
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

  it("SIRA (veri geç gelir): ilk durum gelmeden 'cihaz bulunamadı' denmez; gelince yazar", async () => {
    mockSnap.stm = "warning";
    mockHaveRealData = false;
    const u = await open();
    expect(u.queryByTestId("kontrol-cihaz-yok")).toBeNull();
    mockHaveRealData = true;
    u.rerender(<ControlScreen />);
    expect(u.getByTestId("kontrol-cihaz-yok")).toBeTruthy();
  });

  it.each(["automatic", "manual"])("KRİTİK SIRA (kablo çıkar, geri takılır; s. 164): %s sekmesinde neden düğmenin üstünde yazar, düğme sönüktür (YE-3: basınca «Hasta seçilmedi» deyip asıl engeli gizliyordu); takılınca ikisi de kalkar", async (sekme) => {
    mockMemory.current = { sekme };
    mockHasta = { id: "h9", name: "Tarçın" };
    const u = await open();
    if (sekme === "automatic") await press(u, "kontrol-hedef-0");
    const id = sekme === "automatic" ? "kontrol-otomatik-baslat" : "kontrol-toplu-baslat";
    const locked = u.getByTestId(id).props.accessibilityState?.disabled;
    expect(u.queryByTestId("kontrol-cihaz-yok")).toBeNull();
    mockSnap.stm = "warning";
    u.rerender(<ControlScreen />);
    expect(u.getByTestId("kontrol-cihaz-yok")).toHaveTextContent("Cihaz bulunamadı. USB kablosunu ve gücünü kontrol edin.");
    expect(u.getByTestId(id).props.accessibilityState?.disabled).toBe(true);
    mockSnap.stm = "online";
    u.rerender(<ControlScreen />);
    expect(u.queryByTestId("kontrol-cihaz-yok")).toBeNull();
    expect(u.getByTestId(id).props.accessibilityState?.disabled).toBe(locked);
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

describe("Seans sürerken ve bitince", () => {
  const ON = {
    isActive: true, elapsedSec: 605, remainingSec: 595, dbSessionId: 7,
    treatment: { isActive: true, mode: "Otomatik", patientName: "Tarçın", frequencyHz: 87, intensityMt: 1, elapsedSec: 605, durationSec: 1200, remainingMin: 10 },
  };
  it("genişte bobin tablosu özetin yerine sağa geçer; kabin çizimi seans kartındadır, yan çevrik telefonda yer yoktur", async () => {
    mockSession = ON;
    windowSize(WIDE);
    const u = await open();
    expect(u.queryByTestId("kontrol-ozet")).toBeNull();
    expect(u.queryByTestId("kontrol-otomatik-baslat")).toBeNull();
    expect(u.getAllByTestId("coil-table")).toHaveLength(1);
    expect(mockCard.mock.calls[mockCard.mock.calls.length - 1][0].cabin).toEqual(expect.objectContaining({ content: expect.anything() }));
    windowSize({ width: 844, height: 390, scale: 1, fontScale: 1 });
    u.rerender(<ControlScreen />);
    expect(mockCard.mock.calls[mockCard.mock.calls.length - 1][0].cabin).toBeUndefined();
  });

  it.each([
    [{ session_status: "completed", duration_minutes: 20 }, "Seans tamamlandı\\.20 dk"],
    [{ session_status: "stopped", duration_minutes: 10 }, "Seans bitti\\.10 dk"],
  ])("bitince satır ne kadar sürdüğünü kayıttan yazar (%j → %s)", async (session, text) => {
    mockRecord = { session };
    mockSession = ON;
    const u = await open();
    mockSession = {};
    u.rerender(<ControlScreen />);
    await act(async () => {});
    expect(u.getByTestId("kontrol-gozlem-satiri")).toHaveTextContent(new RegExp(text));
  });

  it("Manuel'de satırların düzeni genişliğe uyar: telefonda katlı, gelişmiş kutulara yer yoksa iki sıra, genişte sütun", async () => {
    mockMemory.current = { sekme: "manual" };
    const narrow = { ...WIDE, width: 780 };
    for (const [size, advanced, layout] of [[PHONE, false, "compact"], [narrow, false, "columns"], [narrow, true, "stacked"], [{ ...WIDE, width: 880, height: 600 }, false, "compact"], [{ ...WIDE, width: 1700 }, true, "columns"]] as const) {
      windowSize(size);
      const u = await open();
      if (advanced) await press(u, "kontrol-gelismis");
      mockRow.mockClear();
      u.rerender(<ControlScreen />);
      expect([size.width, advanced, [...new Set(mockRow.mock.calls.map(([p]) => p.layout))]]).toEqual([size.width, advanced, [layout]]);
      u.unmount();
    }
  });
});
