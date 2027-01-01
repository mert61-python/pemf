/**
 * @jest-environment jsdom
 */
/**
 * 2.4.4 DA4: AI ekranında sonuç kutusu ne biliyorsa onu söyler (düzenek KP3 / KP8 web süitleriyle aynı, sunucu yanıtı `fetch`te sahte).
 *  BG58 / BG89  sunucu nedeni ve yapılacağı söylediyse kutu "girdiyi ve bağlantıyı denetleyin" demez (413, 415, 422, 429, 503, 507).
 *  BG57         böbrek formu: "abc" sessizce atılmaz, sunucu hangi kutu olduğunu söyler; sonuç kaç değere dayandığını yazar.
 *  BG55         kontrol kuyucuğu yanlış sınıflandıysa başlık "0 kanser" / "hepsi sağlıklı" demez, renk güvence vermez.
 *  BG65         elle seçilen A1 köşesi ve kontrol kuyucukları "değiştirilmiş ayarlar" satırında yazar.
 *  BG66         A1 seçenekleri ve etiketi dar ekranda alt satıra geçer.
 *  BG71         yara açıldıysa fark yeşil yazılmaz.
 *  BG22, DS-12  hücre adının yanında görüntüdeki rengi; yüz ağrısında değerlendirilen yüzün kırpılmış hâli.
 *  BG100        ev sahibinin fotoğraf sonucunda "kesin tanı değildir".
 *  TG 19        yüzle ilgili öneri yalnız yüz modülünde.
 *  DA-19 #3     ısı haritası isteği konturu ister.
 *  DA-42 (AI)   başlıklar yazıldığı gibi görünür; stil büyütmez (`textTransform` telefonun dilini kullanır, Türkçede "I" / "İ" bozulur).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    SafeAreaView: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children),
  };
});
let mockKip: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => false }));
let mockHastaNo = 244000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `da4-${mockHastaNo}`, name: `Tekir-${mockHastaNo}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({
  canceled: false, assets: [{ uri: "blob:yok", name: mockDosyaAdi, file: new File(["TIF"], mockDosyaAdi) }] })) }));
let mockDosyaAdi = "0sa.tif";
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import { act } from "react";
import i18n from "i18next";
import { colors } from "@/theme/tokens";
import { closeModule, rowLabels, scoreLabel } from "./aiHubNavigationWeb";
import { alanlar, ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const NE_YAPMALI = () => T("ai.hataKutusu.neYapmali");

let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  mockDosyaAdi = "0sa.tif";
  ozel = () => undefined;
  webKur((y) => ozel(y) as never);
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  webSok();
  await i18n.changeLanguage("tr");
});

const govde = () => document.body.textContent || "";
const id = (testID: string) => document.querySelector(`[data-testid="${testID}"]`) as HTMLElement | null;
const hepsi = (testID: string) => Array.from(document.querySelectorAll(`[data-testid="${testID}"]`)) as HTMLElement[];
const kutu = () => id("analiz-hata-kutusu");
const rgb = (h: string) => { const n = parseInt(h.slice(1, 7), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
/** Metni TAM `metin` olan en derin eleman. */
const metinli = (metin: string) => Array.from(document.querySelectorAll("*")).filter(
  (e) => (e.textContent || "").trim() === metin && !Array.from(e.children).some((c) => (c.textContent || "").trim() === metin),
).pop() as HTMLElement | undefined;
const renk = (metin: string) => { const e = metinli(metin); if (!e) throw new Error(`metin yok: ${metin}`); return getComputedStyle(e).color; };

async function modulAc(kip: typeof mockKip, modul: string) {
  mockKip = kip;
  await ekraniCiz(s);
  await etiketeBas(s, T(modul));
}
async function analizEt(kip: typeof mockKip, modul: string, baslat: string, uc: string, yanit: unknown, durum = 200) {
  ozel = (y) => (y === uc ? [durum, yanit] : undefined);
  await modulAc(kip, modul);
  web.dosyaSiradaki = new File(["KARE"], "secilen.jpg", { type: "image/jpeg" });
  await metneBas(s, T("ai.ortak.dosyaSec"));
  await s.bosalt(4);
  await metneBas(s, T(baslat));
  await s.bosalt(6);
}
async function evFotografi(yanit: unknown, durum = 200, basliklar?: Record<string, string>) {
  mockKip = "pet_owner";
  ozel = (y) => (y === "/ai/vision/landmark" ? [durum, yanit, basliklar] : undefined);
  await ekraniCiz(s);
  web.dosyaSiradaki = new File(["KARE"], "kedi.jpg", { type: "image/jpeg" });
  await metneBas(s, T("ai.ortak.dosyaSec"));
  await s.bosalt(8);
}
const TERMAL = ["veterinarian", "ai.modul.termal.ad", "ai.fgs.analiziBaslat", "/ai/vision/thermal"] as const;

describe("BG58 · BG89 — hata kutusu nedeni biliyorsa genel öneri yazmaz", () => {
  it.each([
    [400, "Gen sütun sayısı uyuşmuyor: beklenen 60660, gelen 12. 1. sütun örnek adı olmalı."],
    [413, "Görüntü çok büyük (25 MB üstü). Daha küçük bir dosya seçin."],
    [415, "Bu dosya biçimi açılmıyor. JPG ya da PNG seçin."],
    [422, "Görüntü yarım kalmış ya da bozuk. Başka bir fotoğraf seçin."],
    [429, "Şu anda başka bir değerlendirme sürüyor. Bitince yeniden deneyin."],
    [503, "Yapay zekâ modelleri bu bilgisayara kurulu değil. Uygulamayı yeniden kurun."],
    [507, "Diskte yer kalmadı. Yer açıp yeniden deneyin."],
  ])("%s: yalnız sunucunun cümlesi", async (durum, neden) => {
    await analizEt(...TERMAL, { detail: neden }, durum);
    expect(kutu()?.textContent).toContain(neden);
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
  });

  it("YENİ-B15: uygulamanın kendi girdi denetimi (belirti sayısı, ölçüm aralığı, böbrek değerleri, petri ayarı) ne yapılacağını kendisi söyler → genel öneri yok", async () => {
    const denetle = (ileti: string) => {
      expect(kutu()?.textContent).toContain(ileti);
      expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
      expect(kutu()?.textContent).not.toContain(T("ai.hataKutusu.tekrarDene")); // aynı girdiyle yeniden denemek bir şey değiştirmez
    };
    await modulAc("veterinarian", "ai.modul.hastalik.ad");
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    denetle(T("ai.hastalik.enAz2Semptom"));
    for (const b of ["halsizlik", "kusma"]) await etiketeBas(s, T(`ai.hastalik.semptom.${b}`));
    await s.yaz(T("ai.hastalik.form.atesEtiketi"), "100");
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    denetle(T("ai.hastalik.gecersizAralik", { label: T("ai.hastalik.form.ates"), lo: 25, hi: 46 }));
    await s.sok();
    s = new Sahne();
    await modulAc("researcher", "ai.modul.bobrekHastaligi.ad");
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    denetle(T("ai.ckd.onKontrol", { minAlan: 6, dolu: 0, eksik: "" }).split("(")[0]);
    await s.sok();
    s = new Sahne();
    await modulAc("researcher", "ai.modul.petriKuyu.ad");
    web.dosyaSiradaki = new File(["KARE"], "secilen.jpg", { type: "image/jpeg" });
    await metneBas(s, T("ai.ortak.dosyaSec"));
    await s.bosalt(4);
    await etiketeBas(s, T("ai.petri.gelismisEtiketi"));
    const etiket = T("ai.petri.ayar.kuyuSkorEsigi.etiket");
    for (const [ham, ileti] of [["5", T("ai.petri.aralikDisi", { etiket, alt: 0, ust: 1, ham: "5" })], ["x", T("ai.petri.sayiGirin", { etiket, vars: "~" }).split("~")[0]]]) {
      await s.yaz(etiket, ham);
      await metneBas(s, T("ai.fgs.analiziBaslat"));
      await s.bosalt(4);
      denetle(ileti);
    }
    expect(postlar("/ai/vision/em_petri")).toHaveLength(0);
  });

  it("KARŞIT: nedeni söylenmeyen hata (500; 422 ama çerçevenin alan listesi; 503 ama İngilizce ağ geçidi metni) → 'Ne yapmalı' kalır", async () => {
    await analizEt(...TERMAL, { detail: "Termal analiz sırasında hata oluştu." }, 500);
    expect(kutu()?.textContent).toContain(NE_YAPMALI());
    for (const [durum, detail] of [[422, [{ loc: ["body", "file"], msg: "field required" }]], [503, "Service Unavailable"]] as const) {
      ozel = (y) => (y === "/ai/vision/thermal" ? [durum, { detail }] : undefined);
      await metneBas(s, T("ai.hataKutusu.tekrarDene"));
      await s.bosalt(6);
      expect(kutu()?.textContent).toContain(T("ai.hata.analizSirasinda"));
      expect(kutu()?.textContent).toContain(NE_YAPMALI());
    }
  });

  it("ev sahibi fotoğrafı: 503 nedeni tek başına; bağlantı hatasında öneri kalır", async () => {
    const neden = "Yapay zekâ modelleri bu bilgisayara kurulu değil. Uygulamayı yeniden kurun.";
    await evFotografi({ detail: neden }, 503);
    expect(kutu()?.textContent).toContain(neden);
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
    ozel = (y) => (y === "/ai/vision/landmark" ? { hata: new TypeError("Failed to fetch") } : undefined);
    await metneBas(s, T("ai.hataKutusu.tekrarDene"));
    await s.bosalt(8);
    expect(kutu()?.textContent).toContain(NE_YAPMALI());
  });

  it("ev sahibi: görüntü türü reddi sade cümleye çevrilir, genel öneri eklenmez", async () => {
    await evFotografi({ detail: "Bu modül renkli kedi fotoğrafı bekliyor; bu görüntü gri tonlamalı tıbbi görüntü (CT / röntgen)." }, 422, { "X-PEMF-Neden": "goruntu_turu" });
    expect(kutu()?.textContent).toContain(T("ai.hayvanSahibi.renkliFotograf"));
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
  });

  it("cihazdaki eski sürüm bu analizi tanımıyorsa ne yapılacağı yazar (404: uç yok), genel öneri eklenmez", async () => {
    await analizEt(...TERMAL, { detail: "Not Found" }, 404);
    expect(kutu()?.textContent).toContain(T("ortak.hata.ucYok"));
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
  });

  it.each<[string, [number, unknown], string]>([
    ["başarısız sonuç, nedeni `error` alanında", [200, { status: "error", error: "Hücre katmanı bulunamadı." }], "Hücre katmanı bulunamadı."],
    ["nedensiz başarısız sonuç", [200, { status: "error" }], "ai.hata.analizSirasinda"],
    ["modeli hazırlanmayan 429", [429, { detail: "Başka analiz sürüyor, bitmesini bekleyin." }], "Başka analiz sürüyor, bitmesini bekleyin."],
  ])("yara kapanma: %s", async (_n, yanit, metin) => {
    mockDosyaAdi = "yara.png";
    ozel = (y) => (y === "/ai/vision/scratch" ? yanit : undefined);
    await modulAc("researcher", "ai.modul.yaraKapanma.ad");
    await metneBas(s, T("ai.scratch.dosyaSec"));
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    expect(kutu()?.textContent).toContain(metin.startsWith("ai.") ? T(metin) : metin);
  });

  it("yara kapanma: bozuk dosyanın nedeni tek başına", async () => {
    mockDosyaAdi = "yarim.png";
    ozel = (y) => (y === "/ai/vision/scratch" ? [422, { detail: "Görüntü yarım kalmış ya da bozuk." }] : undefined);
    await modulAc("researcher", "ai.modul.yaraKapanma.ad");
    await metneBas(s, T("ai.scratch.dosyaSec"));
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    expect(kutu()?.textContent).toContain("Görüntü yarım kalmış ya da bozuk.");
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
  });
});

describe("BG57 — böbrek formu", () => {
  async function yaz(alan: string, deger: string) {
    const etiket = alan === "age" ? T("hasta.form.yasEtiketi") : T(`ai.ckd.alan.${alan}`);
    const el = Array.from(document.querySelectorAll("input")).find((e) => e.getAttribute("aria-label") === etiket);
    if (!el) throw new Error(`"${etiket}" kutusu yok`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, deger);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const YANIT = { status: "success", label: "notckd", prob_pct: 12, model: "ExtraTrees" };
  async function degerlendir(yanit: unknown, durum = 200, kreatinin = "1,2") {
    ozel = (y) => (y === "/ai/disease/kidney" ? [durum, yanit] : undefined);
    await modulAc("researcher", "ai.modul.bobrekHastaligi.ad");
    for (const [k, v] of [["age", "7"], ["sg", "1,02"], ["al", "1"], ["bu", "40"], ["sc", kreatinin], ["hemo", " "], ["bp", "80"]] as const) await yaz(k, v);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(4);
  }

  it("sayı olmayan değer sessizce atılmaz: yazıldığı gibi gider, sunucunun cümlesi kutuda tek başına", async () => {
    const neden = "Kreatinin “1,2x” sayı değil (0,1–100 mg/dL olmalı).";
    await degerlendir({ detail: neden }, 422, "1,2x");
    expect(postlar("/ai/disease/kidney")[0].govde).toEqual({ age: 7, bp: 80, sg: 1.02, al: 1, bu: 40, sc: "1,2x", explain: true });
    expect(kutu()?.textContent).toContain(neden);
    expect(kutu()?.textContent).not.toContain(NE_YAPMALI());
  });

  it("sonuç kaç değere dayandığını söyler (sunucunun saydığı); '24 değere dayanır' demez", async () => {
    await degerlendir({ ...YANIT, filled_fields: 6, total_fields: 24, imputed_fields: 18 });
    expect(govde()).toContain(T("ai.ckd.noktaDolu", { dolu: 6, toplam: 24 }));
    expect(T("ai.ckd.noktaDolu", { dolu: 6, toplam: 24 })).toBe("24 değerden 6 tanesi girildi; boş kalanları model tahmin etti.");
    expect(govde()).not.toContain("girilen 24 klinik değere");
  });

  it("hepsi girildiyse tahminden söz edilmez; sayıyı göndermeyen eski sunucuda satır hiç yok", async () => {
    await degerlendir({ ...YANIT, filled_fields: 24, total_fields: 24, imputed_fields: 0 });
    expect(govde()).toContain(T("ai.ckd.noktaTam", { toplam: 24 }));
    expect(govde()).not.toContain("model tahmin etti");
    ozel = (y) => (y === "/ai/disease/kidney" ? [200, YANIT] : undefined);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(4);
    expect(govde()).toContain(T("ai.ckd.nokta2"));
    expect(govde()).not.toContain("girildi");
  });
});

const KUYU = (well_id: string, label = "healthy") => ({ well_id, label, centroid_cabin_mm: [1, 2, 3], area_mm2: 150 });
const PETRI = (ek: { nedenler?: string[]; varsayimlar?: string[]; plate?: object; classification?: object; kanser?: number }) => {
  const wells = [KUYU("A1", ek.kanser ? "cancer" : "healthy"), KUYU("A2"), KUYU("A3")];
  return {
    status: "success", success: true, method: "plate_grid", mm_per_px: 0.118, wells, n_wells: 3, n_cancer: ek.kanser ?? 0, n_healthy: 3 - (ek.kanser ?? 0),
    plate: ek.plate ?? {}, classification: ek.classification ?? {},
    pemf_kapisi: { surulebilir: false, pemf_gecerli: false, nedenler: ek.nedenler ?? [], eylem: "", mesajlar: [],
      varsayimlar: (ek.varsayimlar ?? []).map((kod) => ({ kod, metin: kod })) },
  };
};
const petri = (ek: Parameters<typeof PETRI>[0]) =>
  analizEt("researcher", "ai.modul.petriKuyu.ad", "ai.fgs.analiziBaslat", "/ai/vision/em_petri", PETRI(ek));

describe("BG55 — kontrol kuyucuğu yanlış sınıflandı", () => {
  it.each(["control_cancer_missed", "control_healthy_flagged"])("%s: başlık sonucun kullanılamayacağını söyler, renk güvence vermez", async (kod) => {
    await petri({ nedenler: ["pemf_gecersiz", kod] });
    const baslik = T("ai.petri.sonuc.baslikKontrolYanlis", { count: 3 });
    expect(baslik).toBe("3 kuyu · kontrol kuyucuğu yanlış çıktı, bu sonucu kullanmayın");
    expect(renk(baslik)).toBe(rgb(colors.text));
    expect(govde()).toContain(T("ai.petri.sonuc.kontrolYanlisMetin"));
    expect(govde()).not.toContain(T("ai.petri.sonuc.hepsiSaglikli", { count: 3 }));
    expect(govde()).not.toContain(T("ai.petri.sonuc.kanserYok"));
  });

  it("KARŞIT: kontrol sorunu yoksa aynı sonuç 'hepsi sağlıklı' başlığını alır", async () => {
    await petri({ nedenler: ["pemf_gecersiz"] });
    expect(govde()).toContain(T("ai.petri.sonuc.hepsiSaglikli", { count: 3 }));
    expect(govde()).toContain(T("ai.petri.sonuc.kanserYok"));
  });

  it("KARŞIT: başka neden (kamera eğik) başlığı değiştirmez; neden listesi hiç gelmese de çizilir", async () => {
    await petri({ nedenler: ["oblique_view"], kanser: 1 });
    expect(govde()).toContain(T("ai.petri.sonuc.baslik", { count: 3, nc: 1, n_healthy: 2 }));
  });
});

describe("BG65 — elle yapılan seçim sonuçta yazar", () => {
  it("A1 köşesi ve kontrol kuyucukları 'değiştirilmiş ayarlar' satırında", async () => {
    await petri({ plate: { a1_secildi: true, a1_corner: "br" }, classification: { control_healthy: ["A1", "D6"], control_cancer: ["B2"] } });
    const satir = T("ai.petri.etkin.baslik", { ayarlar: [
      T("ai.petri.etkin.a1Kose", { kose: T("ai.petri.a1KoseAdi.sagAlt") }),
      T("ai.petri.etkin.saglikliKontrol", { kuyular: "A1, D6" }), T("ai.petri.etkin.boyaliKontrol", { kuyular: "B2" })].join(" · ") });
    expect(satir).toBe("Bu sonuç değiştirilmiş ayarlarla üretildi: A1 köşesi sağ-alt · sağlıklı kontrol A1, D6 · boyalı kontrol B2");
    expect(govde()).toContain(satir);
  });

  it("KARŞIT: köşeyi sunucu varsaydıysa / kontrol yoksa satır yok", async () => {
    await petri({ plate: { a1_secildi: false, a1_corner: "tl" }, classification: { control_healthy: [], control_cancer: [] } });
    expect(govde()).toContain(T("ai.petri.sonuc.hepsiSaglikli", { count: 3 }));
    expect(id("petri-etkin-ayarlar")).toBeNull();
    expect(govde()).not.toContain("değiştirilmiş ayarlarla");
  });
});

it("BG66 — A1 seçenekleri ve etiketi dar ekranda alt satıra geçer, hiçbir seçeneğin adı kesilmez", async () => {
  await modulAc("researcher", "ai.modul.petriKuyu.ad");
  await etiketeBas(s, T("ai.petri.gelismisEtiketi"));
  const grup = document.querySelector(`[role="radiogroup"][aria-label="${T("ai.petri.a1Kose")}"]`) as HTMLElement;
  expect(getComputedStyle(grup).flexWrap).toBe("wrap");
  expect(getComputedStyle(grup).flexShrink).toBe("1");
  expect(grup.parentElement?.firstElementChild?.textContent).toBe(T("ai.petri.a1Kose"));
  expect(getComputedStyle(grup.parentElement as HTMLElement).flexWrap).toBe("wrap");
  const secenekler = Array.from(grup.querySelectorAll('[role="radio"]'));
  expect(secenekler).toHaveLength(5);
  for (const x of secenekler) expect(getComputedStyle(x.firstElementChild as HTMLElement).whiteSpace).not.toBe("nowrap");
});

describe("BG71 — iki yara görüntüsünün farkı", () => {
  async function ikiAnaliz(ilk: number, son: number) {
    await modulAc("researcher", "ai.modul.yaraKapanma.ad");
    for (const [ad, pct] of [["0sa.tif", ilk], ["24sa.tif", son]] as const) {
      ozel = (y) => (y === "/ai/vision/scratch" ? [200, { status: "success", n_cells: 100, closure: { closure_pct: pct, mean_gap_um: 100, max_gap_um: 200, gap_area_mm2: 1 } }] : undefined);
      const secici = Array.from(document.querySelectorAll('[role="button"]')).find((e) => (e.textContent || "").trim() === T("ai.scratch.dosyaSec")) as HTMLElement;
      mockDosyaAdi = ad;
      await act(async () => { secici.click(); });
      await s.bosalt(4);
      await metneBas(s, T("ai.fgs.analiziBaslat"));
      await s.bosalt(6);
    }
    await metneBas(s, T("ai.scratch.karsilastir"));
  }
  it.each([
    [20, 60, "+", "40,0", colors.good],
    [60, 20, "", "-40,0", colors.warn],
    [30, 30, "", "0,0", colors.text],
  ])("%%%s → %%%s", async (ilk, son, isaret, fark, beklenen) => {
    await ikiAnaliz(ilk, son);
    const metin = T("ai.scratch.delta", { isaret, fark }).trim();
    expect(renk(metin)).toBe(rgb(beklenen));
    expect(id("scratch-fark")?.textContent).toContain(metin);
  });

  it("iki yüzde de arayüz dilinin ondalık ayracıyla, basamağı değişmeden yazar", async () => {
    await ikiAnaliz(29.3, 61.5);
    const satir = (p1: string, p2: string) => T("ai.scratch.karsilastirmaSatiri", { e1: "0sa", p1, e2: "24sa", p2, g1: "100", g2: "100" });
    expect(govde()).toContain(satir("29,3", "61,5"));
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(govde()).toContain(satir("29.3", "61.5"));
    await act(async () => { await i18n.changeLanguage("tr"); });
  });
});

describe("BG22 · DS-12 · DA-19 #3 · TG 19 — görüntü modülleri", () => {
  const SAYIM = { status: "success", image_base64: "X", counts: { erythrocyte: 150, "punctate reticulocyte": 5, "aggregate reticulocyte": 1 } };
  const RET = ["veterinarian", "ai.modul.retikulosit.ad", "ai.fgs.analiziBaslat", "/ai/vision/reticulocytes"] as const;

  it("hücre adının yanında sunucunun kutu rengi; renk gelmezse / bozuksa işaret yok", async () => {
    await analizEt(...RET, { ...SAYIM, class_colors: { erythrocyte: "#0072B2", "punctate reticulocyte": "#E69F00", "aggregate reticulocyte": "red;" } });
    expect(hepsi("hucre-rengi").map((e) => getComputedStyle(e).backgroundColor)).toEqual(["rgb(0, 114, 178)", "rgb(230, 159, 0)"]);
    expect(rowLabels("ai-sonuc").filter((x) => / · \d+$/.test(x))).toEqual(["Eritrosit · 150", "Noktalı retikülosit · 5", "Agrege retikülosit · 1"]);
    ozel = (y) => (y === RET[3] ? [200, SAYIM] : undefined);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    expect(hepsi("hucre-rengi")).toHaveLength(0);
  });

  const FGS = { status: "success", image_base64: "X", detected: true, fgs_total: 5, pain_level: "Moderate Pain" };
  it("yüz ağrısı: hekim hangi yüzün değerlendirildiğini görür; sunucu göndermezse kutu yok", async () => {
    await analizEt("veterinarian", "ai.modul.yuzAgrisi.ad", "ai.fgs.analiziBaslat", "/ai/vision/landmark", { ...FGS, face_image_base64: "YUZ64" });
    expect(id("degerlendirilen-yuz")?.innerHTML).toContain("data:image/jpeg;base64,YUZ64");
    expect(id("degerlendirilen-yuz")?.textContent).toContain(T("ai.fgs.degerlendirilenYuz"));
    expect(getComputedStyle(id("degerlendirilen-yuz")!).flexWrap).toBe("wrap"); // büyük yazıda sığmayan ad fotoğrafın altına iner
    ozel = (y) => (y === "/ai/vision/landmark" ? [200, { ...FGS, face_image_base64: null }] : undefined);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    expect(scoreLabel()).toBe("FGS Skoru: 5 / 10");
    expect(id("degerlendirilen-yuz")).toBeNull();
  });

  it("ev sahibi: yüz önizlemesi + 'kesin tanı değildir' (BG100); yüz bulunamadıysa ikisi de yok", async () => {
    await evFotografi({ ...FGS, face_image_base64: "YUZ64" });
    expect(id("degerlendirilen-yuz")?.innerHTML).toContain("YUZ64");
    expect(id("pet-fgs-on-degerlendirme")?.textContent).toBe(T("ai.ses.onDegerlendirmeNotu"));
    await s.sok();
    s = new Sahne();
    mockHastaNo += 1;
    await evFotografi({ status: "success", image_base64: "X", detected: false, fgs_total: null });
    expect(govde()).toContain(T("ai.hayvanSahibi.ozet.tespitYok"));
    expect(id("degerlendirilen-yuz")).toBeNull();
    expect(id("pet-fgs-on-degerlendirme")).toBeNull();
  });

  it("ısı haritası istenince kontur çizimi de istenir; istenmeyince ikisi de gitmez", async () => {
    await modulAc("veterinarian", "ai.modul.termal.ad");
    ozel = (y) => (y === "/ai/vision/thermal" ? [200, { status: "success", image_base64: "X", prediction: { label: "Healthy", confidence: 0.9 } }] : undefined);
    web.dosyaSiradaki = new File(["KARE"], "termal.jpg", { type: "image/jpeg" });
    await metneBas(s, T("ai.ortak.dosyaSec"));
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    await etiketeBas(s, T("ai.xai.isiHaritasiUretEtiketi"));
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    const [once, sonra] = postlar("/ai/vision/thermal").map((p) => alanlar(p.govde));
    expect(once).not.toHaveProperty("xai_gosterim");
    expect(once).not.toHaveProperty("explain");
    expect(sonra).toMatchObject({ explain: "true", xai_gosterim: "kontur" });
  });

  it("TG 19: yüzle ilgili çekim önerileri yalnız yüz ağrısı modülünde; termalde termal görüntünün önerileri", async () => {
    const YUZ = ["ai.fgs.ipucuYuz", "ai.fgs.ipucuYuzOgeleri", "ai.fgs.ipucuTekKedi", "ai.fgs.ipucuAydinlatma"];
    await modulAc("veterinarian", "ai.modul.termal.ad");
    expect(govde()).toContain("Net, yakın ve tek hayvanlı görüntü kullanın");
    for (const k of YUZ) expect(govde()).not.toContain(T(k));
    expect(govde()).not.toMatch(/yüz/i);
    await closeModule();
    await etiketeBas(s, T("ai.modul.yuzAgrisi.ad"));
    for (const k of YUZ) expect(govde()).toContain(T(k));
    expect(T("ai.fgs.ipucuAydinlatma")).toContain("bulanık");
  });
});

it("DA-42: form başlıkları iki dilde yazıldığı gibi görünür; stil telefonun diliyle büyütmez", async () => {
  await modulAc("researcher", "ai.modul.bobrekHastaligi.ad");
  const denetle = (metin: string) => {
    const e = metinli(metin);
    expect(!!e).toBe(true);
    expect(getComputedStyle(e as HTMLElement).textTransform).not.toBe("uppercase");
  };
  denetle("Laboratuvar / Vital");
  await act(async () => { await i18n.changeLanguage("en"); });
  denetle("Laboratory / Vitals");
});
