/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * Y832 (sahip 31-12) · HASTA GÜVENLİĞİ — bilgisayarda seans sürerken üç ACİL DURDUR vardı (seans kartı, ortadaki geniş şerit, sol menünün altı);
 * ortadaki şerit kalkar. Yalnız iki koşul AYNI ANDA doğruyken: sol menünün altındaki çubuk gerçekten çizili VE bu ekranda seans kartı çizili.
 * Kart yoksa, kart bağlantısı / veri / durdurma kuşkuluysa, düzen masaüstü değilse şerit eski yerinde ve boyunda.
 * Koşulun her parçası sonradan gelir ya da düşer → sıra testleri; sürüş varken hiçbir çizimde basılabilir ACİL DURDUR sayısı 0 olmaz.
 * GERÇEK: AppShell, GlobalEmergencyStop + body portalı, iki ekran, SessionProgressCard, useResponsive. SAHTE: canlı veri, seans kancası, STOP isteği.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/TopLayer", () => jest.requireActual("@/components/ui/TopLayer.web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/modules", () => ({ ...jest.requireActual("@/services/modules"), useModulSuruyor: () => false }));
const mockBarStop = jest.fn(async (): Promise<{ confirmed: boolean; calisiyordu?: boolean }> => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ ...jest.requireActual("@/services/emergencyStop"), performEmergencyStop: () => mockBarStop() }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }), useAltTostBandi: () => 0 }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null, NotificationActions: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
let mockSession: Record<string, unknown>;
jest.mock("@/hooks/useSessionControl", () => ({ useSessionControl: () => mockSession }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, hesaplar: ["v@x.com"], logout: jest.fn() }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }), useOperatorOptional: () => null }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: "1", name: "Boncuk" }, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));

import React, { act } from "react";
import { AppShell } from "@/components/ui/AppShell";
import { ekranEni, Sahne } from "@/context/__tests__/operatorRig";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";

type ScreenKey = "dashboard" | "control";
const STRIP = { dashboard: "ana-acil-durdur", control: "kontrol-acil-durdur-tum" } as const;
const CARD = { dashboard: "ana-seans-karti", control: "kontrol-seans-karti" } as const;
const CARD_STOP = () => kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi");
const BAR_STOP = () => kritikMetin("guvenlik.acilDurdur.erisimEtiketi");

const mockCardStop = jest.fn();
/** Kancanın seansı: kart yalnız buna bakar. */
const session = (isActive: boolean, over: object = {}) => {
  mockSession = {
    isActive, treatment: isActive ? { isActive: true, mode: "Manuel", frequencyHz: 40, intensityMt: 1, remainingMin: 9, elapsedSec: 60, durationSec: 600 } : null,
    elapsedSec: isActive ? 60 : 0, remainingSec: isActive ? 540 : 0, loading: false, starting: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, durdurmaTeyitsiz: () => false, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: mockCardStop, benimse: jest.fn(),
    dbSessionId: isActive ? 7 : null, seansNesli: 1, ...over,
  };
};
/** Canlı görüntü: `recorded` sunucunun seans kaydı, `running` çalışan bobin. */
const live = ({ recorded, running, snap = {}, ...over }: { recorded: boolean; running: boolean; snap?: object; [k: string]: unknown }) => {
  mockLive = {
    wsConnected: true, gercekWsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, donanimBelirsiz: false, eslesmemis: false,
    sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    alanAbone: () => () => undefined, ikizAbone: () => undefined, ikizDinle: () => () => undefined, cihazBildirimiDinle: () => () => undefined,
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline", patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
      notifications: [], system: {}, sessions: [],
      activeTreatment: { isActive: recorded, mode: "Manuel", frequencyHz: 40, intensityMt: 1, remainingMin: 9, elapsedSec: 60, durationSec: 600 },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
        id, running: running && id === 1, connected: true, stm32Driven: true, frequencyHz: 40, dutyCycle: 20, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
      })),
      ...snap,
    },
    ...over,
  };
};
const RUNNING = { recorded: true, running: true };
const IDLE = { recorded: false, running: false };

let s: Sahne;
let screen: ScreenKey;
const App = () => (
  <AppShell activeRoute={screen} onRouteChange={() => undefined}>{screen === "dashboard" ? <DashboardScreen /> : <ControlScreen />}</AppShell>
);
const draw = () => s.ciz(<App />);
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const bar = () => byId("acil-durdur-cubugu");
const cardStop = () => document.querySelector<HTMLElement>(`[data-testid="${CARD[screen]}"] [aria-label="${CARD_STOP()}"]`);
const strip = () => byId(STRIP[screen]);
/** Ekrandaki basılabilir ACİL DURDUR düğmeleri: kart, şerit, çubuk. */
const stops = () => [cardStop(), strip(), bar()].filter((el): el is HTMLElement => !!el && el.getAttribute("aria-disabled") !== "true");
const shown = () => ({ card: !!cardStop(), strip: !!strip(), bar: !!bar() });

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  (globalThis as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "{}", headers: { get: () => "application/json" } }));
  mockBarStop.mockClear();
  mockCardStop.mockClear();
  ekranEni(1280, 800);
  session(true);
  live(RUNNING);
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  jest.restoreAllMocks();
});

describe.each<ScreenKey>(["dashboard", "control"])("Y832 · %s", (key) => {
  beforeEach(() => { screen = key; });

  it.each([[1280, 800], [1920, 1080], [2560, 1440]])("KIRMIZI: bilgisayarda (%i × %i) seans sürerken İKİ ACİL DURDUR: kart + sol menünün altı; ikisi de durdurur, adları ayrı", async (w, h) => {
    ekranEni(w, h);
    await draw();
    expect(shown()).toEqual({ card: true, strip: false, bar: true });
    expect(stops()).toHaveLength(2);
    expect(stops().map((el) => el.getAttribute("aria-label"))).toEqual([CARD_STOP(), BAR_STOP()]);
    expect(CARD_STOP()).not.toBe(BAR_STOP());
    expect(stops().every((el) => el.tabIndex === 0)).toBe(true);
    await act(async () => cardStop()!.click());
    expect(mockCardStop).toHaveBeenCalledTimes(1);
    await act(async () => bar()!.click());
    expect(mockBarStop).toHaveBeenCalledTimes(1);
  });

  it("şerit kalkınca yerinde boş kutu kalmaz: karttan sonra ekranın kendi içeriği gelir (tek boşluk)", async () => {
    await draw();
    const next = byId(CARD[key])!.nextElementSibling as HTMLElement;
    expect(next.dataset.testid).toBe(key === "dashboard" ? "ana-izleme" : "kontrol-sutunlar");
  });

  describe("KRİTİK: iki koşuldan biri yoksa ya da durum kuşkuluysa şerit KALIR", () => {
    it.each<[string, () => void]>([
      ["kart yokken çalışan bobin", () => { session(false); live({ recorded: false, running: true }); }],
      ["kart yokken sunucuda süren seans", () => { session(false); live(RUNNING); }],
      ["USB koptu (seans kaydı açık)", () => live({ ...RUNNING, snap: { stm: "offline" } })],
      ["kartın durumu belirsiz", () => live({ ...RUNNING, donanimBelirsiz: true })],
      ["sunucu bağlantısı yok", () => live({ ...RUNNING, wsConnected: false })],
      ["canlı veri eski", () => live({ ...RUNNING, telemetryStale: true })],
      ["cihaz kilitli", () => live({ ...RUNNING, snap: { estopMandali: { aktif: true, zaman: 1 } } })],
      ["durdurma teyitsiz", () => live({ ...RUNNING, snap: { estopTeyit: { teyitli: false, zaman: 1 } } })],
    ])("%s", async (_name, arrange) => {
      arrange();
      await draw();
      expect(shown()).toMatchObject({ strip: true, bar: true });
    });

    it("bu bilgisayardaki basış doğrulanamadı (sunucu iletisi gelmeden)", async () => {
      await draw();
      expect(strip()).toBeNull();
      mockBarStop.mockResolvedValueOnce({ confirmed: false });
      await act(async () => bar()!.click());
      await draw();
      expect(strip()).not.toBeNull();
    });

    it.each([["dar pencere", 1000, 800], ["kısa pencere", 1280, 480], ["tablet dik", 768, 1024], ["telefon", 390, 844]])("%s (%s × %s)", async (_name, w, h) => {
      ekranEni(w, h);
      await draw();
      expect(shown()).toMatchObject({ card: true, strip: true });
    });
  });

  it("KRİTİK (geç gelen veri): seansın ilk ölçümü beklenirken kart «BAŞLIYOR» der, şerit yanıp sönmez; ölçüm 3 sn'de gelmezse çıkar, gelince kalkar", async () => {
    session(true, { elapsedSec: 1, dbSessionId: 8 });
    live({ ...RUNNING, telemetryStale: true });
    await draw();
    expect(strip()).toBeNull();
    session(true, { elapsedSec: 4, dbSessionId: 8 });
    await draw();
    expect(strip()).not.toBeNull();
    live(RUNNING);
    await draw();
    expect(strip()).toBeNull();
  });

  describe("KRİTİK (geç gelen veri): parçalar hangi sırayla gelirse gelsin şerit doğru, sürüş varken basılabilir ACİL DURDUR hiçbir çizimde 0 değil", () => {
    let counts: number[];
    let observer: MutationObserver;
    beforeEach(() => {
      counts = [];
      observer = new MutationObserver(() => counts.push(stops().length));
    });
    afterEach(() => observer.disconnect());
    const watch = () => observer.observe(document.body, { subtree: true, childList: true, attributes: true });

    it("önce kart, sonra canlı veri: şerit çubuk çizilene dek kalır · önce kart düşer: şerit aynı çizimde döner", async () => {
      live({ recorded: false, running: true });
      session(false);
      await draw();
      watch();
      expect(shown()).toEqual({ card: false, strip: true, bar: true });
      session(true); // kart belirdi
      await draw();
      expect(shown()).toEqual({ card: true, strip: false, bar: true });
      session(false); // seans bitti, bobin hâlâ çalışıyor
      await draw();
      expect(shown()).toEqual({ card: false, strip: true, bar: true });
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(2);
    });

    it("kart var, canlı veri sonradan: çubuk yokken kart basılabilir; çubuk gelince şerit kalkar, çubuk düşünce kart kalır", async () => {
      live(IDLE);
      await draw();
      watch();
      expect(shown()).toEqual({ card: true, strip: key === "control", bar: false }); // Ana Ekran şeridi eskisi gibi yalnız sürüşte
      live(RUNNING);
      await draw();
      expect(shown()).toEqual({ card: true, strip: false, bar: true });
      live(IDLE);
      await draw();
      expect(shown()).toEqual({ card: true, strip: key === "control", bar: false });
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
    });

    it("pencere daralır / genişler, kart kopar / döner", async () => {
      await draw();
      watch();
      expect(strip()).toBeNull();
      await act(async () => ekranEni(1000, 800));
      expect(strip()).not.toBeNull();
      await act(async () => ekranEni(1280, 800));
      expect(shown()).toEqual({ card: true, strip: false, bar: true });
      live({ ...RUNNING, snap: { stm: "offline" } });
      await draw();
      expect(shown()).toEqual({ card: true, strip: true, bar: true });
      live(RUNNING);
      await draw();
      expect(shown()).toEqual({ card: true, strip: false, bar: true });
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(2);
    });
  });
});

it("Seans ekranında seans YOKKEN duran soluk şerit kalır (kart yok)", async () => {
  screen = "control";
  session(false);
  live(IDLE);
  await draw();
  expect(shown()).toEqual({ card: false, strip: true, bar: false });
});
