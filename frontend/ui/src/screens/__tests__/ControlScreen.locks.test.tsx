// Author: mertaygn, cglrgrkn
/**
 * Seans ekranının kilitleri (2.4.5 · Y839): AI Pro sekmesi gri + kilit durur, basınca neden söylenir; Başlat düğmeleri modül ve role bağlıdır.
 * SÜREN İŞ KİLİDE BAĞLANMAZ: seans, hazırlık ya da canlı durum bilinmezken sekme açılır, açık sekme sökülmez; ACİL DURDUR ve Durdur hep çalışır.
 * GERÇEK: ControlScreen, `useLock`. SAHTE: ağ, canlı veri, profil, gezinme belleği, alt paneller.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockTreatment: Record<string, unknown>;
let mockLive: { haveRealData: boolean; aiVisionFresh: boolean };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: { name: "Boncuk", species: "Kedi" }, activeTreatment: mockTreatment, notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id, running: false, connected: id < 8, stm32Driven: id < 8, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0, currentA: 0, measuredFields: [] })),
    },
    wsConnected: true, connectionQuality: "live", telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), ...mockLive,
  }),
}));
let mockProfile = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockProfile, isExpert: mockProfile !== "pet_owner", isResearcher: mockProfile === "researcher" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "X" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }) }));
let mockMemory: { current: Record<string, unknown> };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: "h1", name: "Boncuk" }, setSelectedPatient: jest.fn(), kontrolHafizasi: mockMemory }),
}));
jest.mock("@/components/domain/AiProPanel", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { AiProPanel: () => <T>AI PRO PANELİ</T> };
});
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { give, Rights } from "@/context/__tests__/accessRig";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";
import { pause, wideWindow } from "./controlScreenKit";

const NONE = lockOf("module_not_licensed", "clinic_not_licensed");
const NO_CAT = { locks: { "ai-pro-kedi": NONE } };
const WHY = "AI Pro (kedi) kliniğinizde yok. Klinik yöneticinizle görüşün.";
const IDLE = { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
const RUNNING = { ...IDLE, isActive: true, mode: "AI Pro", patientName: "Boncuk", remainingMin: 10, durationSec: 1200, elapsedSec: 60 };
const toast = jest.fn();
const calls: string[] = [];
let size: jest.SpyInstance;
beforeEach(() => {
  mockTreatment = IDLE; mockLive = { haveRealData: true, aiVisionFresh: false }; mockProfile = "veterinarian"; mockMemory = { current: {} };
  toast.mockClear(); setToastHandler(toast); calls.length = 0; size = wideWindow();
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string) => { calls.push(String(url).replace(/^.*\/api/, "")); return { ok: true, status: 200, json: async () => ({ is_active: false }), text: async () => "{}" }; });
});
afterEach(() => { setToastHandler(null); size.mockRestore(); });

type Start = React.ComponentProps<typeof Rights>["start"];
const draw = async (start: Start = null) => {
  const u = render(<Rights start={start}><ControlScreen /></Rights>);
  await act(async () => {});
  return u;
};
type Ui = Awaited<ReturnType<typeof draw>>;
const press = async (u: Ui, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const panel = (u: Ui) => u.queryByText("AI PRO PANELİ") !== null;
const tabLocked = (u: Ui) => /, kilitli$/.test(u.getByTestId("kontrol-sekme-aipro").props.accessibilityLabel);
const stopAll = (u: Ui) => u.queryByLabelText(kritikMetin("guvenlik.acilDurdur.tumBobinlerEtiketi"));

describe("AI Pro sekmesi", () => {
  it("GEÇ GELEN BİLGİ: önce açılır; kilit gelince gri durur, basınca neden söylenir; hak gelince yeniden açılır", async () => {
    const u = await draw();
    expect(tabLocked(u)).toBe(false);
    give(NO_CAT);
    expect(tabLocked(u)).toBe(true);
    await press(u, "kontrol-sekme-aipro");
    expect([panel(u), toast.mock.calls]).toEqual([false, [[WHY, "info"]]]);
    expect(mockMemory.current.sekme).toBeUndefined();
    expect(stopAll(u)).not.toBeNull();
    give({});
    await press(u, "kontrol-sekme-aipro");
    expect(panel(u)).toBe(true);
  });

  it("KRİTİK: açık sekme sonradan gelen kilitle SÖKÜLMEZ ve yeniden basılınca neden söylenmez", async () => {
    const u = await draw();
    await press(u, "kontrol-sekme-aipro");
    give(NO_CAT);
    expect([panel(u), tabLocked(u)]).toEqual([true, false]);
    await press(u, "kontrol-sekme-aipro");
    expect([panel(u), toast.mock.calls.length]).toEqual([true, 0]);
  });

  it.each<[string, () => void]>([
    ["seans sürerken", () => { mockTreatment = RUNNING; }],
    ["canlı durum henüz gelmemişken", () => { mockLive = { haveRealData: false, aiVisionFresh: false }; }],
    ["başka yerden başlatılan hazırlığın görüntüsü gelirken", () => { mockLive = { haveRealData: true, aiVisionFresh: true }; }],
    ["bu ekrandan başlatılan hazırlık sürerken", () => { mockMemory = { current: { aiPro: { suren: "hazirlik" } } }; }],
  ])("KRİTİK: %s sekme kilitliyken de açılır (Durdur içindedir)", async (_n, set) => {
    set();
    const u = await draw(NO_CAT);
    await press(u, "kontrol-sekme-aipro");
    expect([panel(u), toast.mock.calls.length]).toEqual([true, 0]);
  });

  it("süren seansta ve gelen görüntüde sekme kilitli de görünmez", async () => {
    mockTreatment = RUNNING;
    expect(tabLocked(await draw(NO_CAT))).toBe(false);
    mockTreatment = IDLE; mockLive = { haveRealData: true, aiVisionFresh: true };
    expect(tabLocked(await draw(NO_CAT))).toBe(false);
  });

  it("bellekte AI Pro varken kapalıysa hazır ayarla açılır, neden BİR kez söylenir; süren iş varsa AI Pro'yla açılır", async () => {
    mockMemory = { current: { sekme: "aipro" } };
    const u = await draw(NO_CAT);
    expect([panel(u), mockMemory.current.sekme, toast.mock.calls]).toEqual([false, "automatic", [[WHY, "info"]]]);
    u.unmount();
    mockMemory = { current: { sekme: "aipro" } }; mockTreatment = RUNNING;
    const running = await draw(NO_CAT);
    expect([panel(running), mockMemory.current.sekme, toast.mock.calls.length]).toEqual([true, "aipro", 1]);
  });

  it("araştırmada iki hedeften biri açıksa sekme açıktır; ikisi de kapalıysa ilk açılış sessizce hazır ayara iner", async () => {
    mockProfile = "researcher";
    for (const part of ["aipro_petri", "aipro_fantom"]) {
      const one = await draw({ partLocks: { [part]: lockOf("part_not_licensed", "clinic_not_licensed") } });
      expect([panel(one), tabLocked(one)]).toEqual([true, false]);
      await press(one, "kontrol-sekme-manual");
      expect(tabLocked(one)).toBe(false);
      one.unmount();
      mockMemory = { current: {} };
    }
    const none = await draw({ locks: { "petri-fantom": NONE } });
    expect([panel(none), tabLocked(none), toast.mock.calls.length]).toEqual([false, true, 0]);
  });
});

describe("Başlat düğmeleri", () => {
  it.each<[string, Start, string]>([
    ["seans modülü kapalı", { locks: { seans: NONE } }, "Seans yönetimi kliniğinizde yok. Klinik yöneticinizle görüşün."],
    ["klinik hesabı kapalı", { clinic: { id: "c1", name: "Örnek Klinik", active: false }, denied: ["session.start"] }, "Klinik hesabınız kapalı. Klinik yöneticinizle görüşün."],
  ])("KRİTİK (%s): üç Başlat da istek göndermez ve nedenini söyler; ACİL DURDUR çalışır", async (_n, rights, why) => {
    const u = await draw();
    await press(u, "kontrol-sekme-manual");
    await pause();
    give(rights);
    calls.length = 0;
    await press(u, "kontrol-toplu-baslat");
    await press(u, "kontrol-bobin-ayarlariyla-baslat");
    await press(u, "kontrol-sekme-automatic");
    await pause();
    await press(u, "kontrol-otomatik-baslat");
    expect(toast.mock.calls).toEqual([[why, "info"], [why, "info"], [why, "info"]]);
    expect(calls.filter((c) => /start|control|coil/.test(c))).toEqual([]);
    await act(async () => { fireEvent.press(stopAll(u)!); });
    expect(calls.some((c) => c.includes("emergency_stop"))).toBe(true);
  });

  it("teknisyen seans başlatır: üç düğme de kilitsiz", async () => {
    const u = await draw({ role: "technician" });
    await press(u, "kontrol-sekme-manual");
    for (const id of ["kontrol-toplu-baslat", "kontrol-bobin-ayarlariyla-baslat"]) expect(u.getByTestId(id).props.accessibilityLabel).not.toMatch(/kilitli/);
  });
});
