/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * Y791 (sahip 29-12) — bilgisayarda TEK bölüm kuruluysa profil seçim ekranı hiç çizilmez, doğrudan o profile girilir; en az iki bölümde ve
 * liste bilinmiyorken (telefon, başka cihaz) ekran her açılışta gelir. Seçim diske yazılmaz.
 * GERÇEK: AuthGate, MainRouter, UserModeProvider, installedProfiles (adres + localStorage), kabuk, ekranlar, tanıtım, ACİL DURDUR ve STOP yolu.
 * SAHTE: oturum, operatör, canlı veri, `fetch`.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return {
    SafeAreaInsetsContext: R.createContext({ top: 0, bottom: 0, left: 0, right: 0 }), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    SafeAreaView: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children),
  };
});
let mockSession: { email: string } | null = null;
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: mockSession, loading: false, hesaplar: [], hesapEkleniyor: false, hesapEklemeVazgec: jest.fn(), logout: jest.fn(), sessionEnded: false }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));
const mockOperator = { operators: [], active: null, operatorEmail: "a@klinik.com", multiUser: false, kimlikDbOkunamiyor: false, refresh: async () => undefined, lock: () => undefined, touch: () => undefined };
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => mockOperator, useOperator: () => mockOperator, OperatorProvider: ({ children }: { children: unknown }) => children, AUTO_LOCK_MS: 600000,
}));
jest.mock("@/context/EntitlementContext", () => ({
  useEntitlement: () => ({ tier: "pro", trialing: false, trialDaysLeft: 0, realtime: true, research: true }),
  EntitlementProvider: ({ children }: { children: unknown }) => children,
}));
const mockIdle = {
  gateway: "online", mqtt: "devre_disi", stm: "online", patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
  coils: [] as unknown[], sessions: [], notifications: [], system: {},
};
let mockSnapshot: unknown = mockIdle;
jest.mock("@/context/LiveDataContext", () => {
  const { tanitimDeposu, useTanitimDurumu } = require("@/tutorial/tourCard");
  const FIXED = {
    donanimBelirsiz: false, connectionQuality: "live", wsConnected: true, telemetryStale: false, haveRealData: true, sensorHistory: {}, unreadCount: 0,
    reconnect: () => undefined, markAllRead: () => undefined, clearNotifications: () => undefined, refresh: async () => undefined,
    alanAbone: () => () => undefined, ikizAbone: () => undefined, ikizDinle: () => () => undefined, cihazBildirimiDinle: () => () => undefined,
  };
  return {
    useLiveData: () => {
      const { acik } = useTanitimDurumu();
      return { ...FIXED, tanitimAcik: acik, gercekSnapshot: mockSnapshot, snapshot: acik ? tanitimDeposu.anlikGoruntu(mockSnapshot) : mockSnapshot };
    },
    LiveDataProvider: ({ children }: { children: unknown }) => children,
  };
});
jest.mock("@/lazyScreens", () => {
  const screen = (name: string, load: () => Record<string, unknown>) => () => Promise.resolve({ default: load()[name] });
  const none = () => Promise.resolve({ default: () => null });
  return {
    tembelEkranlar: {
      AiHubScreen: screen("AiHubScreen", () => require("@/screens/AiHubScreen")), SettingsScreen: screen("SettingsScreen", () => require("@/screens/SettingsScreen")),
      ControlScreen: none, PatientScreen: none, TreatmentHistoryScreen: none, AiHistoryScreen: none, DemaSimulatorScreen: none, KpiDashboardScreen: none, SensorMonitorScreen: none,
    },
  };
});
jest.mock("@/services/config", () => ({
  ...jest.requireActual("@/services/config"),
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:18000/api", bridgeBaseUrl: "http://127.0.0.1:18000/api", websocketUrl: "ws://x" },
}));
jest.mock("@/screens/AuthScreen", () => ({ AuthScreen: () => "giris-ekrani" }));
/** Seçim ekranı kaç kez çizildi: hemen geçilen (yanıp sönen) ekran da sayılır. */
const mockWelcomeDrawn = jest.fn();
jest.mock("@/screens/WelcomeScreen", () => {
  const real = jest.requireActual("@/screens/WelcomeScreen");
  return { WelcomeScreen: () => { mockWelcomeDrawn(); return require("react").createElement(real.WelcomeScreen); } };
});
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_h, name) => (name === "__esModule" ? true : () => null) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }), RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(), requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => false), shareAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(async () => undefined), selectionAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: {}, NotificationFeedbackType: {},
}));

import React, { act } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createRoot, type Root } from "react-dom/client";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ToastProvider } from "@/components/ui/ToastProvider";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { activeProfile } from "@/services/activeProfile";
import { AuthGate } from "@/PemfApp";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { gosterimiBosalt } from "@/tutorial/demo";
import { GOSTERIM, kaydetGosterim } from "@/tutorial/sections/demo";
import { tanitimDeposu } from "@/tutorial/tourCard";

const KEY = "pemf_installed_profiles";
const T = (k: string): string => i18n.t(k as never) as unknown as string;
const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => {
  const stop = String(url).endsWith("/hardware/emergency_stop");
  const body: Record<string, unknown> = stop ? { confirmed: true, status: "success" } : {};
  return { ok: stop, status: stop ? 200 : 404, headers: { get: () => "application/json" }, text: async () => JSON.stringify(body), json: async () => body };
});
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const wait = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function until(name: string, f: () => unknown, maxMs = 8000) {
  const end = Date.now() + maxMs;
  while (!f() && Date.now() < end) await wait(20);
  expect(`${name}: ${f() ? "oldu" : "OLMADI"}`).toBe(`${name}: oldu`);
}
const click = async (el: HTMLElement | null) => { await act(async () => el!.click()); await wait(); };

let root: Root | null = null;
const draw = async () => {
  await act(async () => root!.render(<ToastProvider><ApprovalDialogProvider><AuthGate /></ApprovalDialogProvider></ToastProvider>));
  await wait();
};
/** Sayfayı aç: başlatıcı kurulu bölümleri adreste verir (`null` = adreste liste yok). Yeniden çağrı = sayfa yenileme. */
async function openPage(profiles: string | null) {
  if (root) await act(async () => root!.unmount());
  document.body.innerHTML = "";
  window.history.replaceState(null, "", profiles === null ? "/" : `/?profiles=${profiles}&_=123`);
  const box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  mockWelcomeDrawn.mockClear();
  await draw();
}
async function resize(width: number, height: number) {
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: height });
  await act(async () => void window.dispatchEvent(new Event("resize")));
}
const shell = () => byId("kabuk-baslik") !== null;
/** [seçim ekranı kaç kez çizildi, kabuk açık mı, etkin profil] */
const state = () => [mockWelcomeDrawn.mock.calls.length, shell(), activeProfile()];
const inside = (mode: string) => [0, true, mode];
const onWelcome = () => [byId("karsilama-urun") !== null, shell(), activeProfile()];
const WELCOME = [true, false, null];
/** Başlıktaki profil düğmesi (adı bölüm sayısına göre değişir) ve ekran okuyucuya okunan adı. */
const profileButton = () => byId("kabuk-baslik")!.querySelector<HTMLElement>(["kabuk.profil.degistirEtiketi", "ayarlar.bolum.hesabim"].map((k) => `[role="button"][aria-label="${T(k)}"]`).join());
const buttonName = () => profileButton()?.getAttribute("aria-label");
const openProfileMenu = async () => { await click(profileButton()); await until("profil menüsü", () => byId("profil-menu-hesaplar")); };
/** Ayarlar'da profilin adının ve geçiş düğmesinin durduğu bölüm. */
const openSettings = async () => {
  await click(byId("menu-settings") ?? byId("menu-daha-fazla"));
  if (!byId("ayar-bolum-hesap")) await click(byId("menu-settings"));
  await until("Ayarlar", () => byId("ayar-bolum-hesap"));
  await click(byId("ayar-bolum-hesap"));
};
const demoButton = () => byId("gosterim-kipi");
const menuText = () => byId("profil-menu-hesaplar")!.closest('[aria-modal="true"]')!.textContent!;

beforeEach(async () => {
  await AsyncStorage.clear();
  window.localStorage.clear();
  mockSession = { email: "a@klinik.com" };
  mockSnapshot = mockIdle;
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock.mockClear();
  await resize(1366, 768);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

const SINGLE = [["home", "pet_owner"], ["vet", "veterinarian"], ["research", "researcher"]] as const;

describe("tek bölüm kurulu", () => {
  it.each(SINGLE)("KRİTİK: yalnız %s → seçim ekranı bir kez bile çizilmez, o profilin açılış ekranı gelir; ilk istekler de o profille gider", async (name, mode) => {
    await openPage(name);
    expect(state()).toEqual(inside(mode));
    const headers = fetchMock.mock.calls.map(([, init]) => (init?.headers ?? {}) as Record<string, string>).filter((h) => h["X-PEMF-Dil"]);
    expect(headers.length).toBeGreaterThan(0);
    expect([...new Set(headers.map((h) => h["X-PEMF-Profil"]))]).toEqual([mode]);
  });

  it("KRİTİK: oturum kapanınca / süresi dolunca giriş ekranı; yeniden girince ve sayfa yenilenince yine doğrudan profile", async () => {
    await openPage("vet");
    mockSession = null;
    await draw();
    expect([document.body.textContent, activeProfile()]).toEqual(["giris-ekrani", null]);
    mockSession = { email: "b@klinik.com" };
    await draw();
    expect(state()).toEqual(inside("veterinarian"));
    await openPage("vet");
    expect(state()).toEqual(inside("veterinarian"));
  });

  it("KRİTİK: profil menüsünde kendine dönen satır yok, hesaplar ve çıkış yerinde; dil değişince ve geri tuşunda seçim ekranı gelmez", async () => {
    await openPage("vet");
    await openProfileMenu();
    expect([T("kabuk.profil.degistir"), T("kabuk.mod.veteriner")].filter((m) => menuText().includes(m))).toEqual([]);
    expect([T("ayarlar.bolum.hesabim"), T("kabuk.profil.epostaHesaplari"), T("kabuk.cikis.baslik")].filter((m) => !menuText().includes(m))).toEqual([]);
    __bayrakTestiAyarla(true);
    await act(async () => void (await i18n.changeLanguage("en")));
    await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
    expect(state()).toEqual(inside("veterinarian"));
  });

  it.each(SINGLE.flatMap(([name]) => [[name, "masaüstü", 1366, 768], [name, "dar pencere", 390, 844]] as const))("KRİTİK: yalnız %s, %s → başlıktaki düğme «Profil değiştir» diye okunmaz, açtığı menünün adıyla okunur (TR + EN)", async (name, _window, width, height) => {
    await resize(width, height);
    await openPage(name);
    __bayrakTestiAyarla(true);
    for (const [language, spoken] of [["tr", "Hesabım"], ["en", "My account"]]) {
      await act(async () => void (await i18n.changeLanguage(language)));
      expect([buttonName(), byLabel(T("kabuk.profil.degistirEtiketi"))]).toEqual([spoken, null]);
    }
    await openProfileMenu();
    expect(menuText()).toContain("My account");
  });

  it("KRİTİK: Ayarlar'da profilin adı yazar, «Farklı Bir Profile Geçiş Yap» yok", async () => {
    await openPage("vet");
    await click(byId("menu-settings") ?? byId("menu-daha-fazla"));
    if (!byId("ayar-bolum-listesi")) await click(byId("menu-settings"));
    await until("Ayarlar", () => document.body.textContent!.includes(T("ayarlar.profil.modVeteriner")));
    expect(document.body.textContent).not.toContain(T("ayarlar.profil.gecisYap"));
  });

  it("KRİTİK: ilk açılış önerisi çizilir; tanıtım başlar, yarıda bırakılınca profilin ekranına dönülür", async () => {
    await openPage("vet");
    await until("tanıtım önerisi", () => byId("ogretici-oneri"));
    await openProfileMenu();
    await click(byId("profil-menu-tanitimlar"));
    await until("liste", () => byId("ogretici-liste-v1"));
    await click(byId("ogretici-liste-v1"));
    await until("balon", () => byId("ogretici-balon-metni"));
    await click(byId("ogretici-cik"));
    await until("tanıtım kapandı", () => !byId("ogretici-balon-metni"));
    expect(state()).toEqual(inside("veterinarian"));
  });

  const running = { ...mockIdle, coils: [{ id: 1, running: true, connected: true, frequencyHz: 50, dutyCycle: 20 }], activeTreatment: { ...mockIdle.activeTreatment, isActive: true, durationSec: 1200, remainingMin: 15 } };
  const WINDOWS = [["masaüstü", 1366, 768], ["dar pencere", 390, 844]] as const;
  it.each(SINGLE.flatMap(([name, mode]) => WINDOWS.map(([w, x, y]) => [name, w, mode, x, y] as const)))(
    "KRİTİK (hasta güvenliği): yalnız %s, %s — seans sürerken açılınca ilk ekranda ACİL DURDUR var, basınca STOP gider", async (name, _w, mode, width, height) => {
      await resize(width, height);
      mockSnapshot = running;
      await openPage(name);
      expect(state()).toEqual(inside(mode));
      const button = byLabel("Acil durdur");
      expect([button !== null, button?.getAttribute("aria-disabled") ?? null, button?.closest('[aria-hidden="true"]') ?? null]).toEqual([true, null, null]);
      fetchMock.mockClear();
      await click(button);
      expect(fetchMock.mock.calls.filter(([u, i]) => i?.method === "POST" && String(u).endsWith("/hardware/emergency_stop")).length).toBeGreaterThan(0);
    });
});

describe("en az iki bölüm kurulu ya da liste bilinmiyor", () => {
  it.each([["home,vet"], ["vet,research"], ["home,vet,research"], [null]])("KRİTİK: %s → seçim ekranı her açılışta gelir (seçim hatırlanmaz)", async (profiles) => {
    await openPage(profiles);
    expect(onWelcome()).toEqual(WELCOME);
    await click(byLabel(T("giris.hosGeldin.veterinerProfilEtiketi")));
    expect([shell(), activeProfile()]).toEqual([true, "veterinarian"]);
    await openPage(profiles);
    expect(onWelcome()).toEqual(WELCOME);
  });

  it("KARŞIT: iki bölümde menü profilleri listeler, Ayarlar'daki geçiş düğmesi seçim ekranına döndürür", async () => {
    await openPage("home,vet");
    await click(byLabel(T("giris.hosGeldin.veterinerProfilEtiketi")));
    expect(buttonName()).toBe("Profil değiştir");
    await openProfileMenu();
    expect([T("kabuk.profil.degistir"), T("kabuk.mod.veteriner"), T("kabuk.mod.evcilSahibi")].filter((m) => !menuText().includes(m))).toEqual([]);
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" })));
    await click(byId("menu-settings") ?? byId("menu-daha-fazla"));
    if (!byId("ayar-bolum-listesi")) await click(byId("menu-settings"));
    const button = () => Array.from(document.querySelectorAll<HTMLElement>('[role="button"], button')).find((b) => b.textContent === T("ayarlar.profil.gecisYap")) ?? null;
    await until("geçiş düğmesi", button);
    await click(button());
    expect(onWelcome()).toEqual(WELCOME);
  });
});

describe("kurulu bölümler değişir (localStorage'daki liste bayat)", () => {
  it("KRİTİK: ikinci bölüm kurulunca seçim ekranı geri gelir, tek bölüme düşünce yine atlanır: adresteki liste eskisini ezer", async () => {
    await openPage("home");
    expect(state()).toEqual(inside("pet_owner"));
    await openPage("home,vet");
    expect(onWelcome()).toEqual(WELCOME);
    await openPage("vet");
    expect(state()).toEqual(inside("veterinarian"));
    expect(window.localStorage.getItem(KEY)).toBe("vet");
  });

  const arrives = async (value: string) => {
    window.localStorage.setItem(KEY, value);
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: value })));
    await wait();
  };
  it("KRİTİK SIRA (veri geç gelir): liste seçim ekranı açıkken gelirse tek bölümde profile geçilir; sonra ikincisi eklenince açık ekran değişmez, menüde görünür", async () => {
    await openPage(null);
    expect(onWelcome()).toEqual(WELCOME);
    await arrives("vet");
    expect([shell(), activeProfile(), buttonName()]).toEqual([true, "veterinarian", "Hesabım"]);
    await arrives("home,vet");
    expect([shell(), activeProfile(), buttonName()]).toEqual([true, "veterinarian", "Profil değiştir"]);
    await openProfileMenu();
    expect(menuText()).toContain(T("kabuk.mod.evcilSahibi"));
    await openPage(null);
    expect(onWelcome()).toEqual(WELCOME);
  });

  it("KRİTİK SIRA (veri geç gelir): Ayarlar açıkken ikinci bölüm eklenince geçiş düğmesi gelir, Gösterim kipi seçim ekranına geri gider", async () => {
    await openPage(null);
    await arrives("vet");
    await openSettings();
    const seen = () => [document.body.textContent!.includes(T("ayarlar.profil.gecisYap")), demoButton() !== null];
    expect(seen()).toEqual([false, true]);
    await arrives("home,vet");
    expect(seen()).toEqual([true, false]);
  });

  it("KARŞIT: adreste liste varken başka pencerenin yazdığı değer onu değiştirmez", async () => {
    await openPage("home,vet");
    await arrives("vet");
    expect(onWelcome()).toEqual(WELCOME);
  });
});

describe("gösterim kipi: tek bölümde seçim ekranı yok → düğme Ayarlar'da", () => {
  const REAL = { id: 41, name: "Zeytin", species: "Kedi", breed: "", owner: "Ayşe" };
  const EXAMPLE = () => T("ogretici.ornek.hastaAdi");
  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string) => {
      const patients = /\/patients(\?|$)/.test(String(url));
      const body: Record<string, unknown> = patients ? { status: "success", data: [REAL] } : {};
      return { ok: patients, status: patients ? 200 : 404, headers: { get: () => "application/json" }, text: async () => JSON.stringify(body), json: async () => body };
    });
  });
  afterEach(() => { jest.restoreAllMocks(); kaydetGosterim(); });

  it.each(SINGLE)("KRİTİK: yalnız %s → Ayarlar'dan başlar, yalnız o profilin adımlarını gezer; bitince Ayarlar'a, aynı profile döner, örnek veri kalmaz", async (name, mode) => {
    await openPage(name);
    await openSettings();
    expect(byId("ayar-bolumu-hesap")!.contains(demoButton())).toBe(true);
    await click(demoButton());
    const steps = GOSTERIM.masaustu.adimlar.filter((a) => a.profil === mode).map((a) => a.metin());
    const seen: string[] = [];
    while (byId("ogretici-balon-metni") && seen.length < steps.length) {
      seen.push(byId("ogretici-balon-metni")!.textContent!);
      expect([tanitimDeposu.acikMi(), demoButton()]).toEqual([true, null]);
      laterPress();
      await click(byId("ogretici-ileri"));
    }
    expect(seen).toEqual(steps);
    await until("son basıştan sonra balon kapanır", () => !byId("ogretici-balon-metni"));
    await until("Ayarlar'a dönüş", () => byId("ayar-bolum-listesi"));
    expect([...state(), tanitimDeposu.acikMi(), tanitimDeposu.durum().hastalar]).toEqual([...inside(mode), false, []]);
  });

  it("KRİTİK: yarıda çıkınca da kendi profilinin Ayarlar'ına döner; gerçek kayıtlar geri gelir, yeniden başlatılabilir", async () => {
    await openPage("home");
    await until("gerçek kayıt", () => document.body.textContent!.includes(REAL.name));
    await openSettings();
    await click(demoButton());
    await until("örnek kayıt", () => document.body.textContent!.includes(EXAMPLE()));
    expect(document.body.textContent).not.toContain(REAL.name);
    await click(byId("ogretici-cik"));
    await until("Ayarlar'a dönüş", () => byId("ayar-bolum-listesi"));
    expect([...state(), tanitimDeposu.acikMi()]).toEqual([...inside("pet_owner"), false]);
    await click(byId("menu-ai"));
    await until("gerçek kayıt geri geldi", () => document.body.textContent!.includes(REAL.name));
    expect(document.body.textContent).not.toContain(EXAMPLE());
    await openSettings();
    laterPress();
    await click(demoButton());
    expect(tanitimDeposu.acikMi()).toBe(true);
  });

  it("KRİTİK: cihaz sürerken / kilitliyken düğme kapalı ve nedenini yazar; cihaz durunca açılır (veri geç gelir)", async () => {
    const running = { ...mockIdle, activeTreatment: { ...mockIdle.activeTreatment, isActive: true, durationSec: 1200 } };
    await openPage("vet");
    await openSettings();
    const seen = () => [demoButton()!.getAttribute("aria-disabled"), ["ogretici.engel.gercekSuruyor", "ogretici.engel.mandal"].filter((k) => byId("ayar-bolumu-hesap")!.textContent!.includes(T(k)))];
    expect(seen()).toEqual([null, []]);
    mockSnapshot = running;
    await draw();
    expect(seen()).toEqual(["true", ["ogretici.engel.gercekSuruyor"]]);
    await click(demoButton());
    expect(tanitimDeposu.acikMi()).toBe(false);
    mockSnapshot = { ...mockIdle, estopMandali: { aktif: true } };
    await draw();
    expect(seen()).toEqual(["true", ["ogretici.engel.mandal"]]);
    mockSnapshot = mockIdle;
    await draw();
    expect(seen()).toEqual([null, []]);
  });

  it("oynatılacak adım yoksa düğme çizilmez; panelde profilin adı kalır", async () => {
    await openPage("vet");
    gosterimiBosalt();
    await openSettings();
    expect([demoButton(), byId("ayar-bolumu-hesap")!.textContent!.includes(T("ayarlar.profil.modVeteriner"))]).toEqual([null, true]);
  });

  it("KARŞIT: iki bölümde düğme bugünkü yerinde, seçim ekranında; Ayarlar'da yok. Bitince seçim ekranına dönülür", async () => {
    await openPage("home,vet");
    expect(demoButton()).not.toBeNull();
    await click(byLabel(T("giris.hosGeldin.veterinerProfilEtiketi")));
    await openSettings();
    expect(demoButton()).toBeNull();
    await openPage("home,vet");
    await click(demoButton());
    expect(tanitimDeposu.acikMi()).toBe(true);
    await click(byId("ogretici-cik"));
    expect(onWelcome()).toEqual(WELCOME);
  });
});
