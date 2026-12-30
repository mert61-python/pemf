/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * SHP-23 KALICI KAPI (A:G8.2) — her öğretici bölümü GERÇEK uygulamada baştan sona yürünür (TR + EN), web çizimi (react-native-web + DOM):
 * AuthGate + karşılama + kabuk + gerçek ekranlar + öğretici katmanı + web ölçücüsü (`bul`) + tanıtım deposu + gerçek apiClient.
 * Sahte: oturum, operatör, canlı veri (gerçek kart boşta), `fetch`, ölçüler (jsdom'da yerleşim yok).
 *  - Her adımın vurguladığı öğe O EKRANDA VAR → düğme kalkar / adı / yeri değişirse KIRMIZI.
 *  - "Dokunun" adımında GERÇEK öğeye tıklanır, adımı ürünün kendi işi ilerletir (seans örnek kartta gerçekten başlar / durur).
 *  - Balonun söz ettiği öğe KARARTMANIN ALTINDA DEĞİL (INC-A-69 (3)): vurgulanan öğenin ya da `goster` deliklerinin içinde. Yeni adım tabloya girmeden geçmez.
 *  - Yarıda bırakılan bölüm HANGİ adımda kalırsa kalsın sürünce ilk gösterilen adımın öğesi ekranda (INC-A-69 (4)).
 *  - Bölüm bitince tanıtım kapanır, "izlendi" yazılır. Gerçek sunucuya giden TEK yazma, Durdur'a basılan adımın (v1.a7 · vt1.a3) bir `/session/stop`
 *    isteğidir (INC-A-69 (2)); telefon eşleşmemişse o da gitmez (INC-A-73). Öteki bölümlerde ve sürdürmelerde yazma 0 (INC-A-74 (2)).
 *  - DA-45 (A-G8.2 TD-7): telefon bölümleri UYGULAMADAKİ ölçücüyle de yürünür (`olcucusuz`: karartma yok, dokunuş dinlenmez, her adım [İleri]
 *    ile geçilir) — dokunmadan ve dokunarak. Çizim yine web'dir; gerçek Fabric ağacındaki halka `nativeTarget.DA41.fabric`te ölçülür.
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
/** Uygulamadaki yol: katman web ölçücüsü yerine `olcucusuz` alır; testin kendi `bul`'u gerçek kalır. */
let mockUygulamada = false;
jest.mock("@/tutorial/gauge", () => {
  const gercek = jest.requireActual("@/tutorial/gauge");
  return Object.defineProperty({ __esModule: true, ...gercek }, "webOlcucu", { get: () => (mockUygulamada ? gercek.olcucusuz : gercek.webOlcucu) });
});
// VT3 yalnız bildirim gösterebilen Android uygulamasında kayıtlı → telefon yürüyüşünde sahte bildirim modülü (izin verilmiş).
let mockBildirimModulu: unknown = null;
jest.mock("@/services/noticeBridge", () => ({
  ...jest.requireActual("@/services/noticeBridge"), expoBildirimModulu: () => mockBildirimModulu, izinDurumu: async () => "verildi",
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
import { VETERINER_BILGISAYAR, VETERINER_TELEFON } from "@/tutorial/sections/vet";
import { BOS_KAYIT, kaydiOku, kaydiYaz } from "@/tutorial/registry";
import type { Adim, Bolum, Cihaz } from "@/tutorial/engine";
import { bul, webOlcucu } from "@/tutorial/gauge";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { AuthGate } from "@/PemfApp";
import { apiGet } from "@/services/apiClient";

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
/** Vurgulanan öğeye dokunuş: kullanıcı balonu okur → ekran açıldıktan yarım saniyeden sonra basar (daha erkeni çift basış sayılır, BG92). */
const hedefeDokun = (a: Adim) => {
  laterPress();
  return tikla(bul(a.hedef!));
};
/** [İleri]: her adımın balonu okunur, basışlar arası 0,4 sn'den uzundur (kısası çift dokunuş sayılır). */
const ileriBas = () => {
  laterPress();
  return tikla(id("ogretici-ileri"));
};
/** jsdom animasyon oynatmaz → kapanan pencere (RN-web `Modal`) ağaçta kalırdı; tarayıcının "animasyon bitti" olayını biz veririz. */
const animasyonlariBitir = () => act(async () => {
  for (const p of Array.from(document.querySelectorAll('[aria-modal="true"]')))
    for (let k: Element | null = p; k; k = k.parentElement) k.dispatchEvent(new Event("animationend", { bubbles: true }));
});
const balon = () => id("ogretici-balon-metni")?.textContent ?? null;

async function pencereyiKur(cihaz: Cihaz) {
  const [genislik, yukseklik] = PENCERE[cihaz];
  mockBildirimModulu = cihaz === "telefon" ? {} : null;
  mockUygulamada = false;
  Object.assign(window, { innerWidth: genislik, innerHeight: yukseklik });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: genislik });
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: yukseklik });
  await act(async () => void window.dispatchEvent(new Event("resize")));
}

async function bolumuAc(b: Bolum) {
  const kap = document.createElement("div");
  document.body.appendChild(kap);
  kok = createRoot(kap);
  await act(async () => kok.render(<ToastProvider><AuthGate /></ToastProvider>));
  const profil = { ad: () => i18n.t("giris.hosGeldin.veterinerProfilEtiketi") };
  await kosulda("karşılama", () => bul(profil));
  await tikla(bul(profil));
  await kosulda("kabuk", () => bul({ ad: () => i18n.t("kabuk.profil.degistirEtiketi") }));
  await tikla(bul({ ad: () => i18n.t("kabuk.profil.degistirEtiketi") }));
  await kosulda("Tanıtımlar menüde", () => id("profil-menu-tanitimlar"));
  await tikla(id("profil-menu-tanitimlar"));
  await kosulda(`${b.id} listede`, () => id(`ogretici-liste-${b.id}`));
  await tikla(id(`ogretici-liste-${b.id}`));
}

/** Bağımsız okuma: öğeler ürünün hedef tanımından DEĞİL, ekrandaki yazılarından bulunur. */
const yazili = (metin: string) =>
  Array.from(document.querySelectorAll("*")).filter((el) => el.textContent?.includes(metin) && !Array.from(el.children).some((c) => c.textContent?.includes(metin)))
    .filter((el) => !el.closest('[data-testid="ogretici-katmani"]'));
const etiketli = (parca: string) => Array.from(document.querySelectorAll(`[aria-label*="${parca}"]`));
const kimlikli = (testID: string) => Array.from(document.querySelectorAll(`[data-testid="${testID}"]`));
const degerler = () => [etiketli(i18n.t("kontrol.panel.frekansHz")), etiketli(i18n.t("kontrol.panel.sureDk")), yazili(i18n.t("kontrol.ekran.bobinSecimi"))];
/** Balon: "süre, bobinler ve ölçümler" — ölçüm satırları sıcaklık ve alan grafikleridir. */
const ayrinti = () => [
  i18n.t("kontrol.sinir.sure"), i18n.t("seans.detay.bobinCalismalari"), i18n.t("seans.detay.sicaklikGrafigi"), i18n.t("seans.detay.alanGrafigi"),
].map((m) => yazili(m).filter((el) => el.closest('[aria-modal="true"]')));
/** Balonun "şuna bakın / şunu kullanın" dediği, vurgulanan öğeden AYRI yerdeki öğeler — her küme AYRI AYRI dolu olmalı (DA-45 · TD-G84-3). */
const METNIN_OGELERI: Record<string, () => Element[][]> = {
  "v1.a4": degerler,
  "vt2.a3": degerler,
  "v2.a4": () => [etiketli(i18n.t("hasta.form.yasEtiketi")), kimlikli("hasta-yas-birimi-ay")],
  "v2.a6": () => [yazili(i18n.t("ogreticiVeteriner.v2.ornekAd"))],
  "v4.a1": () => [Array.from(document.querySelectorAll(`[placeholder="${i18n.t("seans.gecmis.araPlaceholder")}"]`))],
  "v4.a3": () => [i18n.t("kontrol.sinir.sure"), i18n.t("seans.detay.mod")].map((m) => yazili(m).filter((el) => el.closest('[data-testid="gecmis-ozet-paneli"]'))),
  "v4.a3k": () => ayrinti().slice(1), // bobinler + iki grafik; süre özette söylendi
  "vt4.a3": ayrinti,
  "v6.a2": () => [yazili(KOD)],
  "v7.a2": () => [yazili(i18n.t("kontrol.sablon.kaydedilecek"))],
};
/** Balon yalnız vurgulanan öğenin kendisini anlatıyor. */
const KENDISI = [
  "v1.a1", "v1.a2", "v1.a5", "v1.a6", "v1.a7", "v1.a8", "v1.a9", "v2.a1", "v2.a2", "v2.a3", "v2.a5", "v3.a1", "v3.a5", "v4.a2", "v4.a4", "v4.a5",
  "v5.a1", "v5.a2", "v5.a3", "v6.a1", "v7.a1", "v7.a3", "v7.a4", "vt1.a1", "vt1.a2", "vt1.a3", "vt1.a4", "vt2.a1", "vt2.a4", "vt3.a1", "vt4.a1", "vt4.a1g", "vt4.a2", "vt4.a4",
  "v1.a3h", "vt2.a2h",
  "v1.a3", "vt2.a2", // "Hasta Ekle" yalnız anılır: basılırsa bölümden çıkılır → bilerek karartmanın altında
  "vt3.a2", // bölüm yalnız telefon uygulamasında; orada karartma çizilmez
];

async function adimiYuru(a: Adim) {
  await kosulda(`${a.id} balonu`, () => balon() === a.metin());
  if (a.hedef) {
    await kosulda(`${a.id} hedefi ekranda`, () => bul(a.hedef!));
    await kosulda(`${a.id} hedefi etkin (soluk düğme gösterilmez)`, () => bul(a.hedef!)?.getAttribute("aria-disabled") !== "true");
    // TD-2: açık pencere varken hedef onun İÇİNDE (arkasındaysa karartma ve vurgu hiç çizilmez).
    await animasyonlariBitir();
    await kosulda(`${a.id} hedefi açık pencerenin arkasında değil`, () => webOlcucu.pencere(a.hedef)?.hedefIcinde ?? true);
    const ogeler = METNIN_OGELERI[a.id];
    if (ogeler) {
      await kosulda(`${a.id} metninin söz ettiği öğelerin HEPSİ ekranda`, () => ogeler().every((g) => g.length > 0));
      const delikler = [a.hedef, ...(a.goster ?? [])].map(bul);
      expect(ogeler().flat().filter((el) => !delikler.some((d) => d?.contains(el))).map((el) => `${a.id} karartmanın altında: ${el.outerHTML.slice(0, 120)}`)).toEqual([]);
    }
  }
  if (a.beklenen !== "hedef") return ileriBas();
  await hedefeDokun(a);
  if (a.tamam) await kosulda(`${a.id} ürünün işiyle tamam`, () => a.tamam!(tanitimDeposu.durum()));
}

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

const DURUMLAR = (["tr", "en"] as const).flatMap((dil) =>
  ([["masaustu", VETERINER_BILGISAYAR], ["telefon", VETERINER_TELEFON]] as [Cihaz, readonly Bolum[]][]).flatMap(([cihaz, l]) => l.map((b) => [b.id, cihaz, dil, b] as const)));

/** Gerçek sunucuya giden yazmaların yolları. */
const gercekYazmalar = () => fetchMock.mock.calls.filter(([, i]) => (i?.method ?? "GET") !== "GET").map(([y]) => String(y).replace(/^.*\/api/, ""));


it.each(DURUMLAR)("KRİTİK: %s (%s, %s) — her hedef ekranda; bölüm gerçek öğelerle sonuna dek yürür", async (bolumId, cihaz, dil, b) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  await pencereyiKur(cihaz);
  await bolumuAc(b);
  for (const a of b.adimlar) await adimiYuru(a);
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect((await kaydiOku("veterinarian")).goruldu).toEqual([bolumId]);
  expect(gercekYazmalar()).toEqual([]); // DA-40: Durdur adımları (v1.a7, vt1.a3) DAHİL — uygulama gerçekte bir şey başlatmadı
});

/**
 * Yalnız [İleri]'ye basan kullanıcıda öğesi ekranda OLMAYAN adımlar: önceki adımın açacağı liste / bölüm / pencere açılmadı (ya da kullanıcı onu
 * çoktan kapattı). Balon yine doğru kalmalı → sözü edilen YERİ adıyla söyler; örnek hastayı [İleri] kendisi seçer.
 */
const ACILMAMIS: Record<string, Record<string, RegExp>> = {
  "vt2.a2": { tr: /^Örnek hasta/, en: /sample patient/ },
  "vt3.a2": { tr: /^Haberleri Bildirimler'de seçin/, en: /^Choose alerts under Notifications/ },
  "vt4.a1g": { tr: /^Daha Fazla'da /, en: /^Under More, / },
  "vt4.a3": { tr: /^Ayrıntı penceresinde /, en: /^The details window / },
};
const UYGULAMA = (["tr", "en"] as const).flatMap((dil) => VETERINER_TELEFON.flatMap((b) => [false, true].map((dokun) => [b.id, dil, dokun ? "dokunarak" : "yalnız [İleri] ile", b, dokun] as const)));

it.each(UYGULAMA)("KRİTİK (DA-45 · TD-7): %s (%s) telefon UYGULAMASINDA %s sonuna dek yürür", async (bolumId, dil, _ad, b, dokun) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  await pencereyiKur("telefon");
  mockUygulamada = true;
  await bolumuAc(b);
  for (const a of b.adimlar) {
    await kosulda(`${a.id} balonu`, () => balon() === a.metin());
    expect([kimlikli("ogretici-karartma").length, kimlikli("ogretici-ileri").length]).toEqual([0, 1]);
    if (!dokun && ACILMAMIS[a.id]) {
      await bekle(200);
      await animasyonlariBitir();
      expect([a.id, bul(a.hedef!)]).toEqual([a.id, null]);
      expect(balon()).toMatch(ACILMAMIS[a.id][dil]);
    } else {
      await kosulda(`${a.id} hedefi ekranda`, () => bul(a.hedef!));
      if (dokun && a.beklenen === "hedef") {
        await hedefeDokun(a);
        if (a.tamam) continue; // ürünün işi ilerletir; öteki adımda dokunuş dinlenmez, balon bekler
        expect(balon()).toBe(a.metin());
      }
    }
    await ileriBas();
  }
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect((await kaydiOku("veterinarian")).goruldu).toEqual([bolumId]);
  expect(gercekYazmalar()).toEqual([]);
});

it("KRİTİK (INC-A-73): eşleşmemiş telefonda VT1 sonuna dek yürür, 'Durdur'a gerçekten basılır → gerçek sunucuya HİÇ yazma gitmez (cihazda süren seans bitmez)", async () => {
  const canliVeri = async (durum: number) => {
    fetchMock.mockImplementationOnce(async () => ({ ok: durum < 300, status: durum, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) }));
    await apiGet("/dashboard-snapshot", null, { silent: true, gercek: true }); // `LiveDataContext.refresh`
  };
  await canliVeri(401);
  const vt1 = VETERINER_TELEFON.find((b) => b.id === "vt1")!;
  await pencereyiKur("telefon");
  await bolumuAc(vt1);
  for (const a of vt1.adimlar) await adimiYuru(a);
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
  expect(gercekYazmalar()).toEqual([]);
  await canliVeri(200);
});

it.each(["tr", "en"])("KRİTİK (INC-A-74 (6)): v4.a1 (%s) örnek hastanın adını söyler; kutuya o adı yazan kullanıcıda örnek satır kalır, bölüm sonuna dek yürür", async (dil) => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage(dil);
  const v4 = VETERINER_BILGISAYAR.find((b) => b.id === "v4")!;
  const ad = i18n.t("ogretici.ornek.hastaAdi").split(" ")[0]; // "Pamuk (örnek)" → kullanıcının yazacağı ad
  await pencereyiKur("masaustu");
  await bolumuAc(v4);
  await kosulda("v4.a1 balonu", () => balon() === v4.adimlar[0].metin());
  expect(balon()).toContain(ad);
  const satir = () => document.querySelectorAll('[data-testid^="gecmis-ac-"]').length;
  await kosulda("örnek satır", () => satir() === 1);
  const yaz = async (metin: string) => {
    const kutu = METNIN_OGELERI["v4.a1"]()[0][0] as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(kutu, metin);
      kutu.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await yaz("Mia");
  await kosulda("başka ad örnek satırı süzer", () => satir() === 0);
  await yaz(ad);
  await kosulda("söylenen ad örnek satırı bulur", () => satir() === 1);
  for (const a of v4.adimlar) await adimiYuru(a);
  await kosulda("tanıtım kapandı", () => !tanitimDeposu.acikMi() && balon() === null);
});

it("KRİTİK: vurgusu olan her adım ya METNIN_OGELERI'nde ya KENDISI'nde (yeni adım balonun söz ettiği öğeyi söylemeden eklenemez)", () => {
  const vurgulu = [...VETERINER_BILGISAYAR, ...VETERINER_TELEFON].flatMap((b) => b.adimlar.filter((a) => a.hedef).map((a) => a.id));
  expect([...Object.keys(METNIN_OGELERI), ...KENDISI].sort()).toEqual(vurgulu.sort());
});

/** Kaldığı yerden sürdürme (INC-A-69 (4)): form / sekme / pencere kapalıyken açılır → adım, onu açan adımdan başlar. */
const SURDURME = ([["masaustu", VETERINER_BILGISAYAR], ["telefon", VETERINER_TELEFON]] as [Cihaz, readonly Bolum[]][]).flatMap(([cihaz, l]) =>
  l.flatMap((b) => b.adimlar.flatMap((a, i) => (i > 0 ? [[a.id, cihaz, b, i] as const] : []))));

it.each(SURDURME)("KRİTİK: %s adımında bırakılan bölüm (%s) sürünce ilk gösterilen adımın öğesi ekranda, adım da oradan yürür", async (_id, cihaz, b, i) => {
  await pencereyiKur(cihaz);
  await kaydiYaz("veterinarian", { ...BOS_KAYIT, kaldigi: { bolum: b.id, adim: i } });
  await bolumuAc(b);
  await kosulda("balon", () => balon() !== null);
  const ilk = b.adimlar.findIndex((a) => a.metin() === balon());
  expect(ilk).toBeGreaterThanOrEqual(0);
  expect(ilk).toBeLessThanOrEqual(i); // ileri atlamaz
  await adimiYuru(b.adimlar[ilk]);
  expect(gercekYazmalar()).toEqual([]);
});
