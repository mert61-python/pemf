/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * UX-104 sonuç kolu (B6, istem 136B G5b-4a; TELEFONDA-BAK 12). ÖLÇÜLEN (yayin 464f3193): ev sahibi "Sonucu veterinere nasıl
 * göndereceğim?" — sonuç kartında paylaş yoktu; Geçmiş → kayıt → kaydır → "Sonucu paylaş (PDF)" (3 dokunuş + 962 px kaydırma).
 * SÖZLEŞME: sonuç kartında tek dokunuşla [Veterinere gönder] — analizin Geçmiş KAYDININ PDF'i (`/ai/log/{kimlik}/pdf`; kimlik
 * `POST /ai/log` yanıtından). Kayıt yokken (yüz bulunamadı → kayıt yazılmaz, UX-069) düğme YOK; "Yeni Fotoğraf"ta kalkar.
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
let mockHastaAdi: string | undefined;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp3h-${mockHastaNo}`, name: mockHastaAdi ?? `Tekir-${mockHastaNo}` } }),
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
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import i18n from "i18next";
import { ekraniCiz, etiketeBas, ileti, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebAparati";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);



const foto = (icerik: string) => new File([icerik], "secilen.jpg", { type: "image/jpeg" });
let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  ozel = () => undefined;
  webKur((y) => ozel(y) as never);
  mockBuMakinede = false;
  mockHastaAdi = undefined;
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

const getler = (yol: string) => web.istekler.filter((i) => i.yontem === "GET" && i.yol === yol);

async function evSahibiDegerlendir(yanit: unknown, kimlik: number | null = 41, ek?: (y: string) => unknown) {
  mockKip = "pet_owner";
  ozel = (y) => {
    const o = ek?.(y);
    if (o !== undefined) return o;
    if (y === "/ai/vision/landmark") return [200, yanit];
    if (y === "/ai/log" && kimlik != null) return [200, { status: "success", id: kimlik }];
    if (y === "/ai/log" && kimlik == null) return [503, { detail: "yazılamadı" }];
    if (y === `/ai/log/${kimlik}/pdf`) return { blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }) };
    return undefined;
  };
  await ekraniCiz(s);
  web.dosyaSiradaki = foto("PO");
  await metneBas(s, T("ai.hayvanSahibi.kamerayiAc"));
  await s.bosalt(8);
}

it("KRİTİK UX-104: sonuç kartında 'Veterinere gönder' — tek dokunuşla KAYDIN PDF'i istenir", async () => {
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 });
  expect(postlar("/ai/log")).toHaveLength(1);
  expect(govdeMetni()).toContain(T("ai.hayvanSahibi.veterinerRaporu"));
  await metneBas(s, T("ai.hayvanSahibi.veterinerRaporu"));
  await s.bosalt(6);
  expect(getler("/ai/log/41/pdf").length).toBeGreaterThan(0);
});

it("KARŞIT: yüz bulunamadı (kayıt yazılmaz) → düğme YOK", async () => {
  await evSahibiDegerlendir({ status: "success", detected: false, fgs_total: null });
  expect(postlar("/ai/log")).toHaveLength(0);
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
});

it("KARŞIT: kayıt yazılamadı (kimlik yok) → düğme YOK; 'Yeni Fotoğraf' düğmeyi kaldırır", async () => {
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, null);
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
});

it("'Yeni Fotoğraf' → önceki kaydın düğmesi kalkar", async () => {
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 });
  expect(govdeMetni()).toContain(T("ai.hayvanSahibi.veterinerRaporu"));
  await metneBas(s, T("ai.hayvanSahibi.yeniFotograf"));
  await s.bosalt(4);
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
});

it("KARŞIT: kayıt isteği AĞ HATASIYLA düştü (kimlik yok) → düğme YOK, analiz sonucu AYNEN", async () => {
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, 41,
    (y) => (y === "/ai/log" ? { hata: new TypeError("Failed to fetch") } : undefined));
  expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.hafif"));
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
});

it("KRİTİK BG40: bilgisayarda düğme 'gönder' demez; PDF Raporlar klasörüne yazılır, dosya adı + [Klasörü aç] + nasıl gönderileceği EKRANDA kalır; yeni fotoğrafta kalkar", async () => {
  mockBuMakinede = true;
  mockHastaAdi = "";
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, 43, // ayrı kayıt: aynı rapora kısa sürede ikinci basış yutulur (dosyaIndir)
    (y) => (y === "/ai/log/43/pdf?kaydet=1" ? [200, { status: "success", yol: "C:/Raporlar/x.pdf" }] : undefined));
  await metneBas(s, T("ai.hayvanSahibi.veterinerRaporu"));
  await s.bosalt(6);
  expect(web.istekler.some((i) => i.yol === "/ai/log/43/pdf?kaydet=1")).toBe(true);
  const kutu = () => document.querySelector('[data-testid="pet-rapor-kaydedildi"]');
  expect(kutu()!.textContent).toContain(T("seans.indir.raporlaraKaydedildiYalin", { ad: "PEMF_AI_analiz_43.pdf" }));
  expect(ileti()).toBeNull(); // kaybolan bildirim değil, kalıcı satır
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinereGonder"));
  expect(govdeMetni()).toContain(T("ai.hayvanSahibi.raporNasilGider"));
  await etiketeBas(s, T("seans.indir.klasoruAcEtiketi"));
  expect(postlar("/history/raporlar_klasoru/ac")).toHaveLength(1);
  await metneBas(s, T("ai.hayvanSahibi.yeniFotograf"));
  expect(kutu()).toBeNull();
});

/** Tarayıcının indirdiği dosyaların adı (`<a download>` tıklanınca). */
async function inenAdlar(is: () => Promise<void>): Promise<string[]> {
  const adlar: string[] = [];
  const tikla = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { adlar.push(this.download); });
  try { await is(); } finally { tikla.mockRestore(); }
  return adlar;
}

it("KRİTİK BG21: inen raporun adında hayvan ve analiz günü var (sunucunun verdiği ad); bilgisayarda ekrana yazılan ad da odur", async () => {
  mockHastaAdi = "Şeker";
  const ad = "PEMF_Yapay_Zeka_Şeker_2026-12-28_51.pdf";
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, 51, (y) => (y === "/ai/log/51/pdf"
    ? { blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }), basliklar: { "content-disposition": `attachment; filename*=utf-8''${encodeURIComponent(ad)}` } }
    : undefined));
  expect(await inenAdlar(async () => { await metneBas(s, T("ai.hayvanSahibi.veterinerRaporu")); await s.bosalt(6); })).toEqual([ad]);

  await s.sok(); s = new Sahne();
  mockBuMakinede = true;
  mockHastaNo += 1;
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, 52,
    (y) => (y === "/ai/log/52/pdf?kaydet=1" ? [200, { status: "success", yol: "C:/Raporlar/x.pdf", ad: ad.replace("_51", "_52") }] : undefined));
  await metneBas(s, T("ai.hayvanSahibi.veterinerRaporu"));
  await s.bosalt(6);
  expect(document.querySelector('[data-testid="pet-rapor-kaydedildi"]')!.textContent)
    .toContain(T("seans.indir.raporlaraKaydedildiYalin", { ad: "PEMF_Yapay_Zeka_Şeker_2026-12-28_52.pdf" }));
});

const isaret = () => document.querySelector('[data-testid="gecmise-kaydet"] [role="checkbox"]') as HTMLElement | null;

it("KRİTİK DA-21: 'Geçmişe kaydet' açık gelir; kaldırınca kayıt silinir, düğmesi kalkar; yeniden konunca yeni kayıt + düğmesi gelir; ekrandan çıkıp dönünce aynı", async () => {
  let no = 40;
  await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 }, 41,
    (y) => (y === "/ai/log" ? [200, { status: "success", id: ++no }] : y === "/ai/log/delete" ? [200, { status: "success" }] : undefined));
  expect(isaret()!.getAttribute("aria-checked")).toBe("true");
  expect(postlar("/ai/log")).toHaveLength(1);
  /** "Son analiz" satırının okuması. */
  const seritOkuma = () => web.istekler.filter((i) => i.yontem === "GET" && i.yol.startsWith("/ai/log?limit=20")).length;
  await etiketeBas(s, T("ai.kayit.gecmiseKaydet"));
  await s.bosalt(6);
  expect(postlar("/ai/log/delete").map((i) => i.govde)).toEqual([{ id: 41, operator_email: "dr@klinik.com" }]);
  expect(isaret()!.getAttribute("aria-checked")).toBe("false");
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
  expect(document.querySelector('[data-testid="pet-son-analiz"]')).toBeNull(); // sonuç ekrandayken "son analiz" yok
  await s.sok(); s = new Sahne();
  await ekraniCiz(s);
  await s.bosalt(6);
  expect(isaret()!.getAttribute("aria-checked")).toBe("false");
  expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.veterinerRaporu"));
  await etiketeBas(s, T("ai.kayit.gecmiseKaydet"));
  await s.bosalt(6);
  expect(postlar("/ai/log")).toHaveLength(2);
  expect(postlar("/ai/log")[1].govde).toEqual(postlar("/ai/log")[0].govde); // aynı hayvan, aynı özet, aynı hekim
  expect(govdeMetni()).toContain(T("ai.hayvanSahibi.veterinerRaporu"));
  const once = seritOkuma();
  await metneBas(s, T("ai.hayvanSahibi.yeniFotograf"));
  await s.bosalt(4);
  expect(seritOkuma()).toBe(once + 1); // sonuç kapanınca satır TAZE okunur (silinen kaydı göstermez)
});

it("DA-21 KARŞIT: yüz bulunamadı → kayıt yok, işaret de yok", async () => {
  await evSahibiDegerlendir({ status: "success", detected: false, fgs_total: null });
  expect(isaret()).toBeNull();
});
