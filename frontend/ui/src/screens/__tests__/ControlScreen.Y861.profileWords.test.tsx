// Author: mertaygn, cglrgrkn
/**
 * Y861 — Deney ekranı kendi işini profilin sözüyle anlatır: araştırmada «deney», veterinerde «seans». Başlatma nedenleri, başlatma ve durum iletileri,
 * satır kilidi, Uygula penceresi ve biten seans satırı iki profilde de koşar; öteki profilin sözü hiçbirinde geçmez.
 * GERÇEK: ControlScreen, bobin satırları, dokunulmayan değer sorusu. SAHTE: ağ, seans kancası, bağlamlar.
 */
const mockAlert = jest.fn();
const mockToast = jest.fn();
const mockConfirm = jest.fn(async () => true);
const mockStart = jest.fn(async () => true);
const mockPost = jest.fn<Promise<unknown>, [string, { coil_ids?: number[]; start?: boolean }]>();
let mockMode = "veterinarian";
let mockSession: object = {};
let mockRecord: object | null = null;
let mockLive: object = {};
let mockSnap: Record<string, unknown> = {};
const mockMemory = { current: {} as Record<string, unknown> };
const mockPatient = { id: "p-9", name: "Fındık" };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string) => (path === "/history/7/details" ? mockRecord : null)),
  apiPost: (path: string, body: { coil_ids?: number[]; start?: boolean }) => mockPost(path, body),
  platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: () => mockConfirm(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, startSession: () => mockStart(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null, ...mockSession,
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, ...mockLive,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const operator = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: operator, useOperatorOptional: operator };
});
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: mockPatient, setSelectedPatient: jest.fn(), kontrolHafizasi: mockMemory }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause, textOf, wideWindow } from "./controlScreenKit";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const E = (k: string, o?: object) => T(`kontrol.ekran.${k}`, o);
const PRESET = { status: "success", parameters: { freq: 87, duty: 47, duration: 30, intensity: 1, source: "literature_exact" } };
const RUNNING = { isActive: true, mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200 };
const snap = (running: number[] = [], over: object = {}) => ({
  gateway: "online", mqtt: "online", stm: "online", patient: { name: "Fındık" }, activeTreatment: { ...RUNNING, isActive: running.length > 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: running.includes(id), connected: true, stm32Driven: true, frequencyHz: running.includes(id) ? 100 : 0, dutyCycle: running.includes(id) ? 25 : 0,
    phase: 0, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0,
  })),
  ...over,
});
type Screen = ReturnType<typeof render>;
const flush = () => act(async () => {});
const open = async (tab = "automatic"): Promise<Screen> => {
  mockMemory.current = { sekme: tab };
  const u = render(<ControlScreen />);
  await pause();
  return u;
};
const press = async (u: Screen, id: string) => {
  laterPress(); // her basış ayrı ve bilinçli
  await act(async () => { fireEvent.press(u.getByTestId(id)); });
};
const type = async (u: Screen, key: string, value: string, row = 0) => {
  await act(async () => { fireEvent.changeText(u.getAllByLabelText(anyCoil(T(key)))[row], value); });
};
const shown = (u: Screen, id: string) => textOf(u.queryByTestId(id));
const lastAlert = () => mockAlert.mock.calls[mockAlert.mock.calls.length - 1].slice(0, 2).join(" | ");

beforeEach(() => {
  wideWindow();
  mockSession = {}; mockRecord = null; mockLive = {}; mockSnap = snap();
  [mockAlert, mockToast].forEach((m) => m.mockClear());
  mockConfirm.mockReset().mockResolvedValue(true);
  mockStart.mockReset().mockResolvedValue(true);
  mockPost.mockReset().mockImplementation(async (path) => (path === "/hardware/auto_preset" ? PRESET : { status: "success", results: [] }));
});
afterEach(() => { jest.restoreAllMocks(); });

describe.each([["researcher", "Arastirma", /seans/i], ["veterinarian", "", /deney/i]] as const)("%s", (mode, twin, other) => {
  /** Bu profilin metni; öteki profilin sözü geçmez. */
  const W = (key: string, o?: object) => {
    const text = E(key + twin, o);
    expect(text).not.toMatch(other);
    return text;
  };
  beforeEach(() => { mockMode = mode; });

  it("KRİTİK: Başlat'ın nedeni: bağlantı yok · hedef yok (bilgisayar, telefon) · boş alan", async () => {
    mockLive = { wsConnected: false };
    const u = await open();
    expect(shown(u, "kontrol-once-baglanin")).toBe(W("onceBaglanin"));
    mockLive = {};
    u.rerender(<ControlScreen />);
    await pause();
    expect(shown(u, "kontrol-once-hedef")).toBe(W("onceHedef"));
    expect(shown(u, "kontrol-hedef-ipucu")).toBe(W("onceHedefSecin"));
    await press(u, "kontrol-hedef-0");
    await type(u, "kontrol.panel.sureDk", "");
    expect(shown(u, "kontrol-once-hedef")).toBe(W("bosAlanlariDoldurun"));
    u.unmount();
    wideWindow(390, 844);
    const small = await open();
    expect(shown(small, "kontrol-once-hedef")).toBe(W("onceHedefSecin"));
  });

  it("KRİTİK: başladı iletisi; olmaz sürede ve sunucu reddinde «başlamadı» (Hazır ayar ve Manuel)", async () => {
    const u = await open();
    await press(u, "kontrol-hedef-0");
    await press(u, "kontrol-otomatik-baslat");
    expect(mockToast).toHaveBeenLastCalledWith(W("seansBasladi", { ad: "Fındık", dk: 30 }), "success");
    mockStart.mockResolvedValue(false);
    await press(u, "kontrol-otomatik-baslat");
    expect(lastAlert()).toContain(W("seansBaslatilamadi"));
    await type(u, "kontrol.panel.sureDk", "-5");
    mockStart.mockClear();
    await press(u, "kontrol-otomatik-baslat");
    expect(lastAlert()).toBe(`${E("gecersizDeger")} | ${E("sureOlmaz")} ${W("seansBaslamadi")}`);
    expect(mockStart).not.toHaveBeenCalled();
    u.unmount();
    const manual = await open("manual");
    mockStart.mockResolvedValue(true);
    await press(manual, "kontrol-toplu-baslat");
    expect(mockToast).toHaveBeenLastCalledWith(W("seansBasladi", { ad: "Fındık", dk: 20 }), "success");
    mockStart.mockResolvedValue(false);
    await press(manual, "kontrol-toplu-baslat");
    expect(lastAlert()).toContain(W("manuelBaslatilamadi"));
  });

  it("önerisi olmayan hedef elle seçilince doz yazılana dek başlatılamadığını söyler", async () => {
    const u = await open();
    await press(u, "kontrol-hedef-0");
    mockPost.mockResolvedValue(null);
    await press(u, "kontrol-hedef-1");
    await press(u, "kontrol-oneri-elle-sec");
    const target = textOf(u.getByTestId("kontrol-hedef-1"));
    expect(shown(u, "kontrol-oneri-alinamadi")).toContain(W("oneriElleBekliyor", { hedef: target }));
    await type(u, "kontrol.panel.dutyYuzde", "20");
    expect(shown(u, "kontrol-oneri-alinamadi")).toContain(E("oneriAlinamadiElle", { hedef: target }));
  });

  it("KRİTİK SIRA: sürerken adıyla; canlı veri eskiyince ve bağlantı kopunca «olabilir» der, kopukken ad yazmaz", async () => {
    mockSession = { isActive: true, treatment: RUNNING, remainingSec: 1200, dbSessionId: 7 };
    mockSnap = snap([1, 2]);
    const u = await open();
    const line = () => shown(u, "kontrol-seans-suruyor");
    expect(line()).toContain(W("seansSuruyor", { ad: "Fındık" }));
    mockLive = { telemetryStale: true };
    u.rerender(<ControlScreen />);
    expect(line()).toContain(W("seansSuruyorBayat", { ad: "Fındık" }));
    mockLive = { wsConnected: false };
    u.rerender(<ControlScreen />);
    expect(line()).toContain(W("seansSuruyorBayatAdsiz"));
    mockLive = {};
    mockSnap = snap([1, 2], { patient: null });
    u.rerender(<ControlScreen />);
    expect(line()).toContain(W("seansSuruyorAdsiz"));
  });

  it.each([["toplu", "kartKilidiToplu", "topluBaslat"], ["bobin", "kartKilidiBobin", "bobinAyarlariylaBaslat"]] as const)(
    "KRİTİK (%s): satır kilidi, Uygula'nın kaynağı ve duran bobinin yolu aynı sözle", async (baslatmaTuru, lock, again) => {
      mockSession = { isActive: true, treatment: { ...RUNNING, baslatmaTuru }, remainingSec: 1200, dbSessionId: 7 };
      mockSnap = snap([1, 2, 3, 4, 6, 7]);
      const u = await open("manual");
      const names = { toplu: E("topluBaslat"), uygula: E("parametreleriUygula") };
      expect(shown(u, "kontrol-kart-kilidi")).toBe(W(lock, names));
      expect(shown(u, "kontrol-uygula-kaynagi")).toBe(baslatmaTuru === "toplu" ? W("uygulaKaynakToplu") : E("uygulaKaynakBobin"));
      await press(u, "kontrol-parametreleri-uygula");
      await flush();
      expect(lastAlert()).toContain(W("durmusBobinSeansta", { bobinler: "5", uygula: names.uygula, durdur: T("kontrol.panel.durdur"), baslat: E(again) }));
      expect(mockPost.mock.calls.filter(([path]) => path === "/coil/batch").map(([, body]) => body.coil_ids)).toEqual([[1, 2, 3, 4, 6, 7]]); // duran bobin sürülmez
    });

  it("KRİTİK: bobinler yeni değere geçti ama kayıt yenilenemediyse uyarı söyler (tek değer, bobin başına)", async () => {
    mockSnap = snap([1, 2, 3, 4, 5, 6, 7]);
    mockPost.mockImplementation(async (path) => (path === "/coil/batch" ? { status: "success", results: [] } : null));
    const u = await open("manual");
    await press(u, "kontrol-gelismis");
    await press(u, "kontrol-parametreleri-uygula");
    await flush();
    expect(lastAlert()).toBe(`${W("kartTazelenemedi")} | ${W("kartTazelenemediGovde", { freq: 100 })}`);
    await type(u, "kontrol.panel.fazDerece", "90", 2);
    await press(u, "kontrol-parametreleri-uygula");
    await flush();
    expect(lastAlert()).toBe(`${W("kartTazelenemedi")} | ${W("kartTazelenemediGovdeBobinBasina")}`);
  });

  it.each([
    [{ session_status: "completed", duration_minutes: 20 }, "tamamlandi"],
    [{ session_status: "interrupted", duration_minutes: 10 }, "yaridaKaldi"],
    [{ session_status: "stopped", duration_minutes: 10 }, "bitti"],
  ])("bitince kayıttaki sonucu yazar (%j)", async (session, key) => {
    mockRecord = { session };
    mockSession = { isActive: true, treatment: RUNNING, remainingSec: 1200, dbSessionId: 7 };
    const u = await open();
    mockSession = {};
    u.rerender(<ControlScreen />);
    await flush();
    const text = T(`hasta.gozlem.${key}${twin}`);
    expect(text).not.toMatch(other);
    expect(shown(u, "kontrol-gozlem-satiri")).toContain(text);
  });
});

describe("Soru açılırken 0 Hz yazılan bobin önce durdurulur", () => {
  const stopAnswer = (answer: unknown) => mockPost.mockImplementation(async (path, body) => (path === "/coil/batch" && body.start === false ? answer : { status: "success", results: [] }));
  it.each([
    ["kart başına sonuç yok", { status: "success" }, true],
    ["bobin durdu", { status: "success", results: [{ status: "stopped" }] }, true],
    ["bobin durmadı", { status: "success", results: [{ status: "error" }] }, false],
    ["yanıt yok", null, false],
  ])("KRİTİK (%s): teyit yalnız sunucu onayladıysa yazar, yoksa durdurmanın onaylanmadığı söylenir", async (_name, answer, confirmed) => {
    mockMode = "veterinarian";
    mockSnap = snap([1, 2, 3, 4, 5, 6, 7], { coils: (snap([1, 2, 3, 4, 5, 6, 7]).coils).map((c) => ({ ...c, frequencyHz: 50 })) }); // kutularda 100 Hz: sorulur
    stopAnswer(answer);
    mockConfirm.mockResolvedValue(false);
    const u = await open("manual");
    await type(u, "kontrol.panel.frekansHz", "0"); // ilk satır: Bobin 1
    await press(u, "kontrol-parametreleri-uygula");
    await flush();
    expect(mockPost.mock.calls.filter(([path]) => path === "/coil/batch").map(([, body]) => [body.coil_ids, body.start])).toEqual([[[1], false]]);
    expect(mockAlert.mock.calls.map(([title]) => title)).toEqual([confirmed ? E("bobinlerDurduruldu") : E("durdurmaOnaylanamadi")]);
  });
});
