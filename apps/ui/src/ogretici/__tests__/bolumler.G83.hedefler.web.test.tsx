/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * SHP-23 KALICI KAPI (E:G8.3) — araştırma + ev sahibi bölümleri ve GÖSTERİM KİPİ gerçek uygulamada baştan sona yürünür (TR + EN), web çizimi.
 * Düzenek A:G8.2 kapısıyla (`bolumler.G82.hedefler`) aynı: AuthGate + karşılama + kabuk + gerçek ekranlar + öğretici katmanı + web ölçücüsü.
 *  - Bölümler `kaydet…()` işlevleri DOĞRUDAN çağrılarak kaydedilir (uygulamanın tek noktalı kaydına bağlı değildir).
 *  - Her adımın vurguladığı öğe O EKRANDA VAR ve soluk değil → düğme kalkar / adı / yeri değişirse KIRMIZI.
 *  - "Dokunun" adımında GERÇEK öğeye tıklanır; bütün yol boyunca gerçek sunucuya TEK yazma isteği gitmez.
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
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    session: { email: "a@klinik.com", token: "t" }, loading: false, hesaplar: [], hesapEkleniyor: false, hesapEklemeVazgec: jest.fn(), logout: jest.fn(),
  }),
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
// LiveDataContext'in tanıtım kolu (kendi testi ayrı): tanıtım açıkken deponun anlık görüntüsü; gerçek kart boşta.
jest.mock("@/context/LiveDataContext", () => {
  const { tanitimDeposu, useTanitimDurumu } = require("@/ogretici/tanitimKarti");
  const BOS = {
    gateway: "online", mqtt: "devre_disi", stm: "online", patient: { name: "", species: "", breed: "", owner: "" },
    activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
    coils: [], sessions: [], notifications: [], system: {},
  };
  const SABIT = {
    gercekSnapshot: BOS, donanimBelirsiz: false, connectionQuality: "live", wsConnected: true, telemetryStale: false, haveRealData: true, sensorHistory: [], unreadCount: 0,
    reconnect: () => undefined, markAllRead: () => undefined, clearNotifications: () => undefined, refresh: async () => undefined,
    alanAbone: () => () => undefined, ikizAbone: () => undefined, ikizDinle: () => () => undefined, cihazBildirimiDinle: () => () => undefined,
  };
  return {
    useLiveData: () => {
      const { acik } = useTanitimDurumu();
      return { ...SABIT, tanitimAcik: acik, snapshot: acik ? tanitimDeposu.anlikGoruntu(BOS) : BOS };
    },
    LiveDataProvider: ({ children }: { children: unknown }) => children,
  };
});
jest.mock("@/tembelEkranlar", () => {
  const ekran = (ad: string, yukle: () => Record<string, unknown>) => () => Promise.resolve({ default: yukle()[ad] });
  const yok = () => Promise.resolve({ default: () => null });
  return {
    tembelEkranlar: {
      ControlScreen: ekran("ControlScreen", () => require("@/screens/ControlScreen")), PatientScreen: ekran("PatientScreen", () => require("@/screens/PatientScreen")),
      TreatmentHistoryScreen: ekran("TreatmentHistoryScreen", () => require("@/screens/TreatmentHistoryScreen")),
      AiHistoryScreen: ekran("AiHistoryScreen", () => require("@/screens/AiHistoryScreen")), AiHubScreen: ekran("AiHubScreen", () => require("@/screens/AiHubScreen")),
      SettingsScreen: ekran("SettingsScreen", () => require("@/screens/SettingsScreen")),
      DemaSimulatorScreen: yok, KpiDashboardScreen: yok, SensorMonitorScreen: yok,
    },
  };
});
jest.mock("@/services/config", () => ({
  ...jest.requireActual("@/services/config"),
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://x" },
}));
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_h, ad) => (ad === "__esModule" ? true : () => null) })); // simgeler ölçülmez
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
import { ToastProvider } from "@/components/ui/ToastProvider";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { ARASTIRMA_BILGISAYAR, ARASTIRMA_TELEFON, kaydetArastirma } from "@/ogretici/bolumler/arastirma";
import { EV_SAHIBI_BILGISAYAR, EV_SAHIBI_TELEFON, kaydetEvSahibi } from "@/ogretici/bolumler/evSahibi";
import { GOSTERIM, kaydetGosterim } from "@/ogretici/bolumler/gosterim";
import { BOS_KAYIT, kaydiOku } from "@/ogretici/kayit";
import type { Adim, Bolum, Cihaz } from "@/ogretici/motor";
import { bul } from "@/ogretici/olcucu";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { AuthGate } from "@/PemfApp";

const KOD = "A3F9K2MP";
/** Gerçek sunucu: yalnız cihazın eşleştirme kodu (Ayarlar › Telefonlar) okunur, öteki uçlar 404. */
const fetchMock = jest.fn(async (u: string, _i?: RequestInit) => {
  const saglik = String(u).endsWith("/health");
  const govde = saglik ? { status: "ok", pairingCode: KOD, deviceId: "cihaz-1" } : {};
  return { ok: saglik, status: saglik ? 200 : 404, headers: { get: () => "application/json" }, text: async () => JSON.stringify(govde), json: async () => govde };
});
/** jsdom'da `Response` yok (tarayıcıda ve uygulamada var) — geçidin ham isteğe verdiği örnek yanıt (kayıtlı ayarlar) okunabilsin. */
class JsdomYaniti {
  readonly status: number;
  constructor(private readonly govde: string, init: { status: number }) {
    this.status = init.status;
  }
  get ok() {
    return this.status < 300;
  }
  json = async () => JSON.parse(this.govde);
}
const PENCERE: Record<Cihaz, [number, number]> = { masaustu: [1366, 768], telefon: [390, 844] };
let kok: Root;

const bekle = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function kosulda(ad: string, f: () => unknown, azamiMs = 6000) {
  const son = Date.now() + azamiMs;
  while (!f() && Date.now() < son) await bekle(20);
  expect(`${ad}: ${f() ? "oldu" : "OLMADI"}`).toBe(`${ad}: oldu`);
}
const tikla = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await bekle();
};
const id = (testID: string) => bul(testID);
const balon = () => id("ogretici-balon-metni")?.textContent ?? null;

const PROFIL_DUGMESI = { ad: () => i18n.t("kabuk.profil.degistirEtiketi") };
const PROFILLER = {
  researcher: { ad: () => i18n.t("giris.hosGeldin.arastirmaProfilEtiketi") },
  pet_owner: { ad: () => i18n.t("giris.hosGeldin.sahipProfilEtiketi") },
};
type Profil = keyof typeof PROFILLER;

async function uygulamayiAc() {
  const kap = document.createElement("div");
  document.body.appendChild(kap);
  kok = createRoot(kap);
  await act(async () => kok.render(<ToastProvider><AuthGate /></ToastProvider>));
  await kosulda("karşılama", () => bul(PROFILLER.pet_owner));
}

async function bolumuAc(profil: Profil, b: Bolum) {
  await uygulamayiAc();
  await tikla(bul(PROFILLER[profil]));
  await kosulda("kabuk", () => bul(PROFIL_DUGMESI));
  await tikla(bul(PROFIL_DUGMESI));
  await kosulda("Tanıtımlar menüde", () => id("profil-menu-tanitimlar"));
  await tikla(id("profil-menu-tanitimlar"));
  await kosulda(`${b.id} listede`, () => id(`ogretici-liste-${b.id}`));
  await tikla(id(`ogretici-liste-${b.id}`));
}

async function adimiYuru(a: Adim) {
  await kosulda(`${a.id} balonu`, () => balon() === a.metin());
  if (a.hedef) {
    await kosulda(`${a.id} hedefi ekranda`, () => bul(a.hedef!));
    await kosulda(`${a.id} hedefi etkin (soluk düğme gösterilmez)`, () => bul(a.hedef!)?.getAttribute("aria-disabled") !== "true");
  }
  if (a.beklenen !== "hedef") return tikla(id("ogretici-ileri"));
  await tikla(bul(a.hedef!));
  if (a.tamam) await kosulda(`${a.id} ürünün işiyle tamam`, () => a.tamam!(tanitimDeposu.durum()));
}

const pencereKur = async (cihaz: Cihaz, dil: string) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  const [genislik, yukseklik] = PENCERE[cihaz];
  Object.assign(window, { innerWidth: genislik, innerHeight: yukseklik });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: genislik });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: yukseklik });
  await act(async () => void window.dispatchEvent(new Event("resize")));
};
const yazmaIstekleri = () => fetchMock.mock.calls.filter(([, i]) => (i?.method ?? "GET") !== "GET").map(([y]) => y);

beforeAll(() => {
  kaydetArastirma();
  kaydetEvSahibi();
  kaydetGosterim();
});
beforeEach(async () => {
  await AsyncStorage.clear();
  document.body.innerHTML = "";
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  (globalThis as { Response?: unknown }).Response = JsdomYaniti;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock.mockClear();
  jest.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 200, top: 200, right: 320, bottom: 248, width: 120, height: 48, x: 200, y: 200 } as DOMRect);
});
afterEach(async () => {
  await act(async () => kok.unmount());
  jest.restoreAllMocks();
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

const LISTE: [Profil, Cihaz, readonly Bolum[]][] = [
  ["researcher", "masaustu", ARASTIRMA_BILGISAYAR], ["researcher", "telefon", ARASTIRMA_TELEFON],
  ["pet_owner", "telefon", EV_SAHIBI_TELEFON], ["pet_owner", "masaustu", EV_SAHIBI_BILGISAYAR],
];
const DILLER = ["tr", "en"] as const;
const DURUMLAR = DILLER.flatMap((dil) => LISTE.flatMap(([profil, cihaz, l]) => l.map((b) => [b.id, profil, cihaz, dil, b] as const)));

it.each(DURUMLAR)("KRİTİK: %s (%s, %s, %s) — her hedef ekranda; bölüm gerçek öğelerle sonuna dek yürür", async (bolumId, profil, cihaz, dil, b) => {
  await pencereKur(cihaz, dil);
  await bolumuAc(profil, b);
  for (const a of b.adimlar) await adimiYuru(a);
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect((await kaydiOku(profil)).goruldu).toEqual([bolumId]);
  expect(yazmaIstekleri()).toEqual([]);
});

it.each(DILLER.flatMap((dil) => (["masaustu", "telefon"] as const).map((cihaz) => [cihaz, dil] as const)))(
  "KRİTİK: Gösterim kipi (%s, %s) — üç profili gezer, her hedef ekranda; bitince profil ekranına döner, 'izlendi' YAZMAZ", async (cihaz, dil) => {
    await pencereKur(cihaz, dil);
    await uygulamayiAc();
    await tikla(id("gosterim-kipi"));
    for (const a of GOSTERIM[cihaz].adimlar) await adimiYuru(a);
    await kosulda("profil ekranı", () => !tanitimDeposu.acikMi() && bul(PROFILLER.pet_owner));
    for (const p of ["veterinarian", "researcher", "pet_owner"] as const) expect(await kaydiOku(p)).toEqual(BOS_KAYIT);
    expect(yazmaIstekleri()).toEqual([]);
  });
