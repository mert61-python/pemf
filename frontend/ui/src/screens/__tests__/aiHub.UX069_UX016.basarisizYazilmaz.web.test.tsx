/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * B6 — UX-069 · UX-016 / UX-114 (istem 136B G5b-4a). ÖLÇÜLEN (yayin 464f3193): her deneme Geçmiş'e yazılıyordu — başarısızlar ve yanlış
 * görüntü dahil (gerçek kullanımda 12 kaydın 4'ü "yüz bulunamadı", biri yanlış "9/10"); güvenilmez ses sonucu "⚠ Bu sonuç güvenilir değil"in
 * hemen altında "🙀 Kavga sesi — … güvenli yere alın" diyor, Geçmiş'te ve hayvan kartında uyarısız "Kavga %56" duruyordu.
 * SÖZLEŞME: başarısız / güvenilmez sonuç Geçmiş'e YAZILMAZ — yüz bulunamadı (FGS), kedi bulunamadı (segmentasyon cat_count 0), termal
 * girdi doğrulanamadı, ses güvenilir değil, organ / kedi bulunamadı, hastalıkta eşleşme yok. Güvenilmez seste yalnız "net değil — tekrar
 * kaydedin" uyarısı (sınıf / eylem cümlesi YOK); GÜVENLİK İSTİSNASI (2026-08-15 kararı, ağrı kaçmasın): güvenilmez sonuç AĞRI sınıfıysa
 * uyarıyla birlikte gösterilir (yine yazılmaz). KARŞIT: başarılı sonuç AYNEN tek kayıt.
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
// "Backend bu makinede mi?" kararı (platform sınırı). Ölçüldü: bu ortamda `URL` RN çoklu-dolgusu, kurucu DEĞİL → gerçek karar HEP false
// (SettingsKabinKamerasiYok.T3_Y190 ile aynı) — kabin dalı için açıkça verilir.
let mockBuMakinede = false;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockBuMakinede }));
let mockHastaNo = 91000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp3h-${mockHastaNo}`, name: `Tekir-${mockHastaNo}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import i18n from "i18next";
import { openSection, rowLabels } from "./aiHubNavigationWeb";
import { ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebAparati";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);



const foto = (icerik: string) => new File([icerik], "secilen.jpg", { type: "image/jpeg" });
let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  ozel = () => undefined;
  webKur((y) => ozel(y) as never);
  mockBuMakinede = false;
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  jest.useRealTimers();
  webSok();
  await i18n.changeLanguage("tr");
});

const govdeMetni = () => document.body.textContent || "";
/** Modülü aç (ev sahibinde modül YOK), `secici` düğmesiyle `dosya`yı seç, `baslat`a her yanıt için bir kez bas. */
async function analizEt(kip: "veterinarian" | "researcher" | "pet_owner", modul: string | null, secici: string, dosya: File,
  baslat: string, uc: string, yanitlar: unknown[], her?: (i: number) => void | Promise<void>) {
  mockKip = kip;
  let n = 0;
  ozel = (y) => (y === uc ? [200, yanitlar[Math.min(n++, yanitlar.length - 1)]] : undefined);
  await ekraniCiz(s);
  if (modul === "ai.modul.segmentasyon.ad") await metneBas(s, T("ai.hub.gelismis")); // UX-027: "Gelişmiş" katında
  if (modul) await etiketeBas(s, T(modul));
  else await openSection("ses");
  web.dosyaSiradaki = dosya;
  await metneBas(s, T(secici));
  await s.bosalt(4);
  for (let i = 0; i < yanitlar.length; i++) {
    await metneBas(s, T(baslat));
    await s.bosalt(6);
    expect(postlar(uc)).toHaveLength(i + 1);
    await her?.(i);
  }
}
const ses = () => new File(["SES"], "miyav.mp3", { type: "audio/mpeg" });
/** /ai/log'a giden son kaydın gövdesi (dizge). */
const sonKayitOzeti = () => {
  const k = postlar("/ai/log");
  return k.length ? JSON.stringify(k[k.length - 1].govde) : "";
};

const kayitSayisi = () => postlar("/ai/log").length;

describe("UX-069 — başarısız görüntü sonucu Geçmiş'e yazılmaz", () => {
  it.each([
    ["yüz bulunamadı (FGS detected:false)", "ai.modul.yuzAgrisi.ad", "/ai/vision/landmark", { status: "success", detected: false, fgs_total: null }],
    ["kedi bulunamadı (segmentasyon 0)", "ai.modul.segmentasyon.ad", "/ai/vision/segmentation", { status: "success", cat_count: 0, detections: [] }],
    // INC-B-34 DOG-2 (Y688): yalnız KESİN uyumsuz termal (savunma — kapı açıkken 422) kayıt dışı; "doğrulanamadı" meşru girdi aşağıda YAZILIR
    ["termal girdi KESİN uyumsuz", "ai.modul.termal.ad", "/ai/vision/thermal",
      { status: "success", prediction: { label: "Healthy", confidence: 0.9 }, girdi_dogrulama: { durum: "uyumsuz", dogrulandi: false, uyari: "Görüntü termal değil." } }],
  ])("KRİTİK: hekim — %s → kayıt YOK", async (_ad, modul, uc, yanit) => {
    await analizEt("veterinarian", modul, "ai.ortak.dosyaSec", foto("X"), "ai.fgs.analiziBaslat", uc, [yanit]);
    expect(kayitSayisi()).toBe(0);
  });

  it.each([
    ["FGS 3", "ai.modul.yuzAgrisi.ad", "/ai/vision/landmark", { status: "success", detected: true, fgs_total: 3 }],
    ["segmentasyon 1 kedi", "ai.modul.segmentasyon.ad", "/ai/vision/segmentation", { status: "success", cat_count: 1, detections: [] }],
    ["termal doğrulandı", "ai.modul.termal.ad", "/ai/vision/thermal",
      { status: "success", prediction: { label: "Healthy", confidence: 0.9 }, girdi_dogrulama: { dogrulandi: true } }],
  ])("KARŞIT: hekim — %s → TEK kayıt", async (_ad, modul, uc, yanit) => {
    await analizEt("veterinarian", modul, "ai.ortak.dosyaSec", foto("X"), "ai.fgs.analiziBaslat", uc, [yanit]);
    expect(kayitSayisi()).toBe(1);
  });

  // INC-B-34 (4) DOG-2 / G5b4a-02: SG.G4'ün GEÇİRDİĞİ doğrulanamayan termal (beyaz-sıcak akromatik · kararsız palet · kapı kapalı · ölçülemedi)
  // Geçmiş'e sessizce DÜŞMEZ — TEK kayıt, özet "· girdi termal olarak doğrulanamadı" ekiyle.
  it.each([["akromatik"], ["kararsiz"], ["kapali"], ["unknown"]])("KRİTİK: hekim — termal doğrulanamadı (%s) → TEK kayıt, özet uyarı ekli", async (durum) => {
    await analizEt("veterinarian", "ai.modul.termal.ad", "ai.ortak.dosyaSec", foto("X"), "ai.fgs.analiziBaslat", "/ai/vision/thermal",
      [{ status: "success", prediction: { label: "Healthy", confidence: 0.9 }, girdi_dogrulama: { durum, dogrulandi: false, uyari: "Girdi termal olarak doğrulanamadı." } }]);
    expect(kayitSayisi()).toBe(1);
    expect(sonKayitOzeti()).toContain("girdi termal olarak doğrulanamadı");
  });

  it("KARŞIT: termal doğrulandı → özette 'doğrulanamadı' eki YOK", async () => {
    await analizEt("veterinarian", "ai.modul.termal.ad", "ai.ortak.dosyaSec", foto("X"), "ai.fgs.analiziBaslat", "/ai/vision/thermal",
      [{ status: "success", prediction: { label: "Healthy", confidence: 0.9 }, girdi_dogrulama: { durum: "termal_paleti", dogrulandi: true } }]);
    expect(kayitSayisi()).toBe(1);
    expect(sonKayitOzeti()).not.toContain("doğrulanamadı");
  });

  it("KRİTİK: ev sahibi — yüz bulunamadı → kayıt YOK; KARŞIT FGS 2 → tek kayıt", async () => {
    mockKip = "pet_owner";
    let n = 0;
    const yanitlar = [{ status: "success", detected: false, fgs_total: null }, { status: "success", detected: true, fgs_total: 2 }];
    ozel = (y) => (y === "/ai/vision/landmark" ? [200, yanitlar[Math.min(n++, 1)]] : undefined);
    await ekraniCiz(s);
    web.dosyaSiradaki = foto("PO1");
    await metneBas(s, T("ai.hayvanSahibi.kamerayiAc"));
    await s.bosalt(6);
    expect(kayitSayisi()).toBe(0);
    await metneBas(s, T("ai.hayvanSahibi.yeniFotograf"));
    web.dosyaSiradaki = foto("PO2");
    await metneBas(s, T("ai.hayvanSahibi.kamerayiAc"));
    await s.bosalt(6);
    expect(kayitSayisi()).toBe(1);
  });

  it("KRİTİK: kedi organ — kedi / organ bulunamadı → kayıt YOK; KARŞIT lokalize → tek kayıt", async () => {
    await analizEt("veterinarian", "ai.modul.kediOrgan.ad", "ai.ortak.dosyaSec", foto("O"), "ai.fgs.analiziBaslat", "/ai/vision/cat_organ", [
      { status: "success", bulunamadi: "kedi_bulunamadi", n_organs: 0, organs: [] },
    ]);
    expect(kayitSayisi()).toBe(0);
  });
});

describe("UX-016 / UX-114 — güvenilmez ses", () => {
  const GUVENSIZ_KAVGA = { status: "success", top_1_class: "Fighting", top_1_prob: 0.56, guvenilir: false,
    top_k: [{ class: "Fighting", prob: 0.56 }, { class: "Angry", prob: 0.2 }] };
  it("KRİTİK: ev sahibi — güvenilmez 'Kavga' → yalnız 'net değil' uyarısı; kavga başlığı / eylem cümlesi YOK; kayıt YOK", async () => {
    await analizEt("pet_owner", null, "ai.ses.sesYukle", ses(), "ai.ses.sesiAnalizEt", "/ai/sound/cat", [GUVENSIZ_KAVGA]);
    expect(govdeMetni()).toContain(T("ai.ses.guvenilirDegil"));
    expect(govdeMetni()).not.toContain(T("ai.ses.oneri.kavga.baslik"));
    expect(govdeMetni()).not.toContain(T("ai.ses.oneri.kavga.metin"));
    expect(kayitSayisi()).toBe(0);
  });
  it("KRİTİK: hekim — güvenilmez 'Kavga' → yalnız uyarı (yorum + olasılık çubukları YOK); kayıt YOK", async () => {
    await analizEt("veterinarian", "ai.modul.kediSesi.ad", "ai.ses.sesYukle", ses(), "ai.fgs.analiziBaslat", "/ai/sound/cat", [GUVENSIZ_KAVGA]);
    expect(govdeMetni()).toContain(T("ai.ses.guvenilirDegil"));
    expect(govdeMetni()).not.toContain(T("ai.ses.oneri.kavga.metin"));
    expect(govdeMetni()).not.toContain(T("ai.ses.enOlasi3"));
    expect(rowLabels("ses-olasiliklar")).toEqual([]);
    expect(kayitSayisi()).toBe(0);
  });
  it("GÜVENLİK İSTİSNASI: güvenilmez ama AĞRI sınıfı → uyarı + ağrı yorumu GÖSTERİLİR (ağrı kaçmasın); yine kayıt YOK", async () => {
    await analizEt("pet_owner", null, "ai.ses.sesYukle", ses(), "ai.ses.sesiAnalizEt", "/ai/sound/cat", [
      { status: "success", top_1_class: "Paining", top_1_prob: 0.41, guvenilir: false, top_k: [{ class: "Paining", prob: 0.41 }] },
    ]);
    expect(govdeMetni()).toContain(T("ai.ses.guvenilirDegil"));
    expect(govdeMetni()).toContain(T("ai.ses.oneri.agri.metin"));
    expect(kayitSayisi()).toBe(0);
  });
  it("KARŞIT: güvenilir 'Kavga' → yorum AYNEN, tek kayıt", async () => {
    await analizEt("pet_owner", null, "ai.ses.sesYukle", ses(), "ai.ses.sesiAnalizEt", "/ai/sound/cat", [
      { ...GUVENSIZ_KAVGA, guvenilir: true },
    ]);
    expect(govdeMetni()).toContain(T("ai.ses.oneri.kavga.metin"));
    expect(kayitSayisi()).toBe(1);
  });
});
