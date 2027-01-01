/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * SHP-23 KALICI KAPI (E:G8.3) — araştırma + ev sahibi bölümleri ve GÖSTERİM KİPİ gerçek uygulamada baştan sona yürünür (TR + EN), web çizimi.
 * Düzenek A:G8.2 kapısıyla (`bolumler.G82.hedefler`) aynı: AuthGate + karşılama + kabuk + gerçek ekranlar + öğretici katmanı + web ölçücüsü.
 *  - Bölümler `kaydet…()` işlevleri DOĞRUDAN çağrılarak kaydedilir (uygulamanın tek noktalı kaydına bağlı değildir).
 *  - Her adımın vurguladığı öğe O EKRANDA VAR ve soluk değil → düğme kalkar / adı / yeri değişirse KIRMIZI.
 *  - Y727 (a): balonun söz ettiği öğe KARARTMANIN ALTINDA DEĞİL — vurgulanan öğenin içinde (ya da adım vurgusuz, karartma yok). Yeni adım tabloya
 *    girmeden geçmez. Y727 (b): bölüm hangi adımda bırakılırsa bırakılsın, sürdüğü adımdan (`acan` zinciri) sonuna dek yürür.
 *  - "Dokunun" adımında GERÇEK öğeye tıklanır; bütün yol boyunca gerçek sunucuya TEK yazma isteği gitmez (tek hoşgörü: at1.a3'ün Durdur'u, bir kez).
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
  const { tanitimDeposu, useTanitimDurumu } = require("@/tutorial/tourCard");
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
jest.mock("@/lazyScreens", () => {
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
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { ToastProvider } from "@/components/ui/ToastProvider";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { ARASTIRMA_BILGISAYAR, ARASTIRMA_TABLET, ARASTIRMA_TELEFON, kaydetArastirma } from "@/tutorial/sections/research";
import { EV_SAHIBI_BILGISAYAR, EV_SAHIBI_TELEFON, kaydetEvSahibi } from "@/tutorial/sections/petOwner";
import { GOSTERIM, kaydetGosterim } from "@/tutorial/sections/demo";
import { SIMULATION, registerSimulation } from "@/tutorial/sections/simulation";
import { BOS_KAYIT, bolumKaydet, kaydiOku, kaydiYaz } from "@/tutorial/registry";
import type { Adim, Bolum, Cihaz } from "@/tutorial/engine";
import { bul } from "@/tutorial/gauge";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { AuthGate } from "@/PemfApp";

const KOD = "A3F9K2MP";
/** Gerçek sunucu: cihazın eşleştirme kodu (Ayarlar › Telefonlar) ve AI Pro durumu (teslim ayarı: petri dozu açık, Y805) okunur, öteki uçlar 404. */
const YANITLAR: Record<string, object> = {
  "/health": { status: "ok", pairingCode: KOD, deviceId: "cihaz-1" },
  "/ai/pro/status": { arastirmaAiProAcik: true, arastirmaAiProFantomAcik: true },
};
const fetchMock = jest.fn(async (u: string, _i?: RequestInit) => {
  const yol = Object.keys(YANITLAR).find((y) => String(u).endsWith(y));
  const govde = yol ? YANITLAR[yol] : {};
  return { ok: !!yol, status: yol ? 200 : 404, headers: { get: () => "application/json" }, text: async () => JSON.stringify(govde), json: async () => govde };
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
/** [İleri]: her adımın balonu okunur, basışlar arası 0,4 sn'den uzundur (kısası çift dokunuş sayılır). */
const ileriBas = () => {
  laterPress();
  return tikla(id("ogretici-ileri"));
};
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

/** Bağımsız okuma: öğeler adımın hedefinden DEĞİL, ekrandaki yazılarından / okunan adlarından bulunur (öğretici katmanı hariç). */
const ekranda = (uyar: (el: Element) => boolean) =>
  Array.from(document.querySelectorAll("*")).filter((el) => uyar(el) && !Array.from(el.children).some(uyar) && !el.closest('[data-testid="ogretici-katmani"]'));
const yazili = (metin: string) => ekranda((el) => !!el.textContent?.includes(metin));
const dugmeler = (ad: string) => Array.from(document.querySelectorAll('[role="button"]')).filter((el) => (el.getAttribute("aria-label") ?? el.textContent) === ad);
const etiketli = (parca: string) => ekranda((el) => !!el.getAttribute("aria-label")?.includes(parca));
const seansKarti = (stopName = i18n.t("seans.kart.durdurEtiketi")) => [
  yazili(tanitimDeposu.durum().hastalar.at(-1)!.name), yazili(i18n.t("seans.kart.kalan")), etiketli(stopName),
];
/** Balonun "burada" dediği, vurgulanan öğenin İÇİNDE (vurgu yoksa ekranda) olması gereken öğeler — her küme için en az biri. */
const METNIN_OGELERI: Record<string, () => Element[][]> = {
  "at1.a1": () => seansKarti(i18n.t("seans.kart.durdurEtiketiArastirma")),
  "gosterim.a2": () => seansKarti(),
  "st1.a5": () => [etiketli(`${i18n.t("hasta.sozluk.sahip.tekil")}: `)],
};
/** Balon yalnız vurgulanan öğenin kendisini anlatıyor ("sonra" basılacağı söylenen ya da yalnız anılan düğme bilerek karartmanın altında). */
const KENDISI = [
  "a1.a1", "a1.a2", "a1.a3", "a1.a4", "a1.a5", "a1.a6", "a1.a7", "a1.a10", "a2.a1", "a2.a2", "a2.a4", "a2.a5", "a3.a1", "a3.a2", "a3.a3", "a3.a7",
  "a4.a1", "a4.a2", "a4.a3", "a4.a4", "a4.a5", "a4.a6", "at1.a2", "at1.a3", "at1.a4", "st1.a1", "st1.a2", "st1.a3", "st1.a4", "st2.a1", "st2.a2", "st3.a3",
  "st4.ses", "st4.a1", "st4.belirti", "st4.a3", "st4.a4", "sp1.a1", "sp1.a4", "sim.a1", "gosterim.a3", "gosterim.a4", "gosterim.a5", "gosterim.a6",
];

async function adimiYuru(a: Adim) {
  await kosulda(`${a.id} balonu`, () => balon() === a.metin());
  // Hoşgörü adıma bağlı: Durdur adımına gelinceye dek (açılış + önceki adımlar) durdurma isteği de 0 (INC-E-44 TD-G86-1).
  if (a.id === "at1.a3") expect(yazmaIstekleri([])).toEqual([]);
  if (a.hedef) {
    await kosulda(`${a.id} hedefi ekranda`, () => bul(a.hedef!));
    // DA-45 (TD-G83-2): aynı yazıyı taşıyan başka düğme YOK → vurgulanan, kullanıcının gördüğü tek "Örnek seçin"dir.
    if (a.id === "a1.a2") expect(dugmeler(i18n.t("hasta.sozluk.arastirma.secKisa"))).toEqual([bul(a.hedef)]);
    await kosulda(`${a.id} hedefi etkin (soluk düğme gösterilmez)`, () => bul(a.hedef!)?.getAttribute("aria-disabled") !== "true");
  }
  const ogeler = METNIN_OGELERI[a.id];
  if (ogeler) {
    await kosulda(`${a.id} metninin söz ettiği öğe ekranda`, () => ogeler().every((g) => g.length > 0));
    const delik = a.hedef && bul(a.hedef);
    expect(ogeler().filter((g) => delik && !g.some((el) => delik.contains(el))).map((g) => `${a.id} karartmanın altında: ${g[0].outerHTML.slice(0, 120)}`)).toEqual([]);
  }
  if (a.beklenen !== "hedef") return ileriBas();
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
/**
 * Gerçek sunucuya giden yazmalar. DURDURMA yalnız Durdur'a basılan adım (at1.a3) yürünürken ve EN ÇOK BİR kez hoş görülür: eşleşmiş telefonun
 * Durdur'u tanıtımda da yutulmaz (INC-A-69 (2)). Öteki yürüyüşlerde 0 — istek zararsız DEĞİL: cihazda süren gerçek seansı bitirir (INC-A-73).
 */
const yazmaIstekleri = (yurunen: readonly Adim[]) => {
  let pay = yurunen.filter((a) => a.id === "at1.a3").length;
  return fetchMock.mock.calls.filter(([, i]) => (i?.method ?? "GET") !== "GET").map(([y]) => y).filter((y) => !(y.endsWith("/session/stop") && pay-- > 0));
};

/** Tablet uygulaması bilgisayar düzenindedir ama bu bölüm web'de listelenmez → hedefler aynı düzende, koşulsuz kopyayla ölçülür (K-e68). */
const TABLET: readonly Bolum[] = ARASTIRMA_TABLET.map((b) => ({ ...b, id: `${b.id}-tablet`, kosul: undefined }));

beforeAll(() => {
  kaydetArastirma();
  registerSimulation();
  TABLET.forEach((b) => bolumKaydet("researcher", "masaustu", b));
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
  ["researcher", "masaustu", [...ARASTIRMA_BILGISAYAR, ...TABLET, SIMULATION]], ["researcher", "telefon", [...ARASTIRMA_TELEFON, SIMULATION]],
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
  expect(yazmaIstekleri(b.adimlar)).toEqual([]);
});

it("KRİTİK (DA-43 · INC-E-40 (2)): petri model paketi kurulu değilken A2 sonuna dek yürür — kart soluk, [İleri] ile geçilir (fantom paket istemez)", async () => {
  await pencereKur("masaustu", "tr");
  YANITLAR["/ai/hazirlik"] = { moduller: [] };
  const b = ARASTIRMA_BILGISAYAR[1];
  let soluk = 0;
  try {
    await bolumuAc("researcher", b);
    for (const a of b.adimlar) {
      await kosulda(`${a.id} balonu`, () => balon() === a.metin());
      if (a.id === "a2.a2") {
        await kosulda("kart soluk", () => bul(a.hedef!)?.getAttribute("aria-disabled") === "true");
        await kosulda("[İleri] çıktı", () => id("ogretici-hedef-kapali") && id("ogretici-ileri"));
        soluk += 1;
        await ileriBas();
      } else if (a.beklenen === "hedef") {
        await kosulda(`${a.id} hedefi ekranda`, () => bul(a.hedef!));
        await tikla(bul(a.hedef!));
      } else await ileriBas();
    }
  } finally {
    delete YANITLAR["/ai/hazirlik"];
  }
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect(soluk).toBe(1);
  expect(yazmaIstekleri(b.adimlar)).toEqual([]);
});

it("KRİTİK (DA-43 · INC-E-40 (1)): araştırma tanıtımının örneği fantom — ekranda kedi / 'Pamuk' yok", async () => {
  await pencereKur("masaustu", "tr");
  await bolumuAc("researcher", ARASTIRMA_BILGISAYAR[0]);
  await adimiYuru(ARASTIRMA_BILGISAYAR[0].adimlar[0]);
  await adimiYuru(ARASTIRMA_BILGISAYAR[0].adimlar[1]);
  await kosulda("örnek listede", () => yazili("Fantom (örnek)").length > 0);
  expect(tanitimDeposu.durum().hastalar.map((h) => [h.name, h.species])).toEqual([["Fantom (örnek)", "Fantom"]]);
  expect(yazili("Pamuk")).toEqual([]);
});

it("KRİTİK (Y727): vurgusu olan her adım ya METNIN_OGELERI'nde ya KENDISI'nde (yeni adım, balonun söz ettiği öğeyi söylemeden eklenemez)", () => {
  const vurgulu = [...LISTE.flatMap(([, , l]) => l), GOSTERIM.masaustu].flatMap((b) => b.adimlar.filter((a) => a.hedef).map((a) => a.id));
  expect(vurgulu.filter((a) => !KENDISI.includes(a) && !METNIN_OGELERI[a])).toEqual([]);
  expect(KENDISI.filter((a) => !vurgulu.includes(a) || METNIN_OGELERI[a])).toEqual([]);
});

/**
 * Sürdürme (DA-45 · TD-G83-1): kayda kullanıcının BIRAKTIĞI adım yazılır, nereden sürdüğü ekrandan okunur — `acan` zincirini ürün çözer, test değil.
 * Bıraktığı adımın kendisinden süren bölüm sonuna dek yürür; bir önceki adıma dönen bölümde o ilk adım yürünür (devamı zaten ölçülüyor).
 */
const SURDURME = LISTE.flatMap(([profil, cihaz, l]) => l.flatMap((b) => b.adimlar.flatMap((a, i) => (i > 0 ? [[a.id, profil, cihaz, b, i] as const] : []))));

it.each(SURDURME)("KRİTİK (Y727): %s adımında bırakılan bölüm (%s, %s) sürünce anlatılan öğe ekranda, bölüm oradan yürür", async (_id, profil, cihaz, b, i) => {
  await pencereKur(cihaz, "tr");
  await kaydiYaz(profil, { ...BOS_KAYIT, kaldigi: { bolum: b.id, adim: i } });
  await bolumuAc(profil, b);
  await kosulda("balon", () => balon() !== null);
  const ilk = b.adimlar.findIndex((a) => a.metin() === balon());
  const [bas, son] = [b.adimlar[ilk], b.adimlar[i]];
  // Ya bıraktığı adım ya da onun öğesini açan (formu / sekmeyi / pencereyi) önceki bir adım.
  expect(ilk === i || (ilk >= 0 && ilk < i && son.acan !== undefined && bas.beklenen === "hedef")).toBe(true);
  const yurunen = ilk === i ? b.adimlar.slice(i) : [bas];
  for (const a of yurunen) await adimiYuru(a);
  if (ilk === i) await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect(yazmaIstekleri(yurunen)).toEqual([]);
});

it.each(DILLER.flatMap((dil) => (["masaustu", "telefon"] as const).map((cihaz) => [cihaz, dil] as const)))(
  "KRİTİK: Gösterim kipi (%s, %s) — üç profili gezer, her hedef ekranda; bitince profil ekranına döner, 'izlendi' YAZMAZ", async (cihaz, dil) => {
    await pencereKur(cihaz, dil);
    await uygulamayiAc();
    await tikla(id("gosterim-kipi"));
    for (const a of GOSTERIM[cihaz].adimlar) await adimiYuru(a);
    await kosulda("profil ekranı", () => !tanitimDeposu.acikMi() && bul(PROFILLER.pet_owner));
    for (const p of ["veterinarian", "researcher", "pet_owner"] as const) expect(await kaydiOku(p)).toEqual(BOS_KAYIT);
    expect(yazmaIstekleri(GOSTERIM[cihaz].adimlar)).toEqual([]);
  });
