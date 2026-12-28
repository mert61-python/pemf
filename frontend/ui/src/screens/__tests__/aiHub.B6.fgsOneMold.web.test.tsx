/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * B6 sonuç kartı tek kalıp — TEL-5 · UX-054 · UX-068 FGS kolu (istem 136B G5b-4a). ÖLÇÜLEN (yayin 464f3193, gerçek telefon 22-12):
 * aynı kedi yüz ağrı ölçeği (FGS) puanı üç ayrı bant tablosuyla üç cümle söylüyordu — ev sahibi FGS 1 / 10'u yeşil boyayıp altında
 * "hafif rahatsızlık / yorgunluk … veterinere danışın" diyordu; "Kliniği Ara" yalnız 6'dan itibaren (sunucu ağrıyı 4'ten sayar); hekim
 * ekranı 1–3'ü "hafif", 6'yı "şiddetli" sayıyordu; Geçmiş / PDF sunucunun bandını (0–1 ağrı yok · 2–3 hafif · 4–6 orta · 7–10 şiddetli)
 * yazıyordu. Ev sahibi kartında sade cümle EN SONDA, renk / simge yoktu (UX-054).
 * SÖZLEŞME: tek bant tablosu = sunucunun `compute_fgs` bantları (`frontend/ui/src/utils/fgsBand.ts`); ev sahibi kartının İLK satırı büyük,
 * renkli, simgeli tek cümle, puan altta; veteriner çağrısı (Kliniği Ara) sunucunun ağrı eşiğinden (≥ 4); hekim yorum bandı aynı tablo.
 * Sınır değerler TEST SABİTİ.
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
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockBuMakinede }));
let mockHastaNo = 91000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com", profile: { clinic_phone: "0532 111 22 33" } } }) }));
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
import { scoreLabel } from "./aiHubNavigationWeb";
import { ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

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
  if (modul) await etiketeBas(s, T(modul));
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
/** /ai/log'a giden son kaydın gövdesi (dizge). */

const { colors } = jest.requireActual("@/theme/tokens");
const hex = (h: string) => { const n = parseInt(h.slice(1, 7), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
/** Metni TAM `metin` olan en derin elemanın hesaplanmış rengi (react-native-web satır içi stil). */
function renk(metin: string): string {
  const el = Array.from(document.querySelectorAll("*")).filter(
    (e) => (e.textContent || "").trim() === metin && !Array.from(e.children).some((c) => (c.textContent || "").trim() === metin),
  ).pop() as HTMLElement | undefined;
  if (!el) throw new Error(`metin yok: ${metin}`);
  return getComputedStyle(el).color;
}
const sira = (m: string) => govdeMetni().indexOf(m);

async function evSahibiDegerlendir(yanit: unknown) {
  mockKip = "pet_owner";
  ozel = (y) => (y === "/ai/vision/landmark" ? [200, yanit] : undefined);
  await ekraniCiz(s);
  web.dosyaSiradaki = foto("PO");
  await metneBas(s, T("ai.hayvanSahibi.kamerayiAc")); // seçim = değerlendirme (UX-053)
  await s.bosalt(6);
  expect(postlar("/ai/vision/landmark")).toHaveLength(1);
}

describe("ev sahibi (PO) — ilk satır tek cümle, bant sunucuyla aynı", () => {
  it("KRİTİK TEL-5: FGS 1 → 'Belirgin ağrı işareti yok' İLK satır, öneri 'ağrı yok' (hafif DEĞİL), Kliniği Ara YOK; puan altta", async () => {
    await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 1, nokta_gorunurlugu_dogrulanmadi: false });
    const baslik = T("ai.hayvanSahibi.ozet.agriYok");
    expect(govdeMetni()).toContain(baslik);
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.agriYok"));
    expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.oneri.hafif"));
    expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.klinigiAra"));
    expect(scoreLabel()).toBe(`${T("ai.hayvanSahibi.agriSkoru")}: 1 / 10`);
    expect(sira(baslik)).toBeLessThan(sira("1/ 10"));
    expect(sira(baslik)).toBeLessThan(sira(T("ai.hayvanSahibi.oneri.agriYok")));
  });

  it("FGS 2 → 'Hafif rahatsızlık olabilir', öneri hafif, Kliniği Ara YOK", async () => {
    await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 2 });
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.ozet.hafif"));
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.hafif"));
    expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.klinigiAra"));
  });

  it("KRİTİK: FGS 4 (sunucunun ağrı eşiği) → 'Ağrı belirtisi — veterinerinizi arayın' + Kliniği Ara; öneri orta", async () => {
    await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 4 });
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.ozet.agri"));
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.orta"));
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.klinigiAra"));
    expect(renk(T("ai.hayvanSahibi.oneri.orta"))).toBe(hex(colors.warn));
  });

  it("FGS 7 → şiddetli öneri + Kliniği Ara; öneri uyarı renginde", async () => {
    await evSahibiDegerlendir({ status: "success", detected: true, fgs_total: 7 });
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.siddetli"));
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.klinigiAra"));
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.ozet.agri"));
    expect(renk(T("ai.hayvanSahibi.oneri.siddetli"))).toBe(hex(colors.warn));
  });

  it("KARŞIT (güvenlik): yüz bulunamadı → 'ağrı yok' güvencesi YOK — 'Yüz net görünmüyor…', puan yok, Kliniği Ara yok", async () => {
    await evSahibiDegerlendir({ status: "success", detected: false, fgs_total: null });
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.ozet.tespitYok"));
    expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.ozet.agriYok"));
    expect(scoreLabel()).toBeNull();
    expect(govdeMetni()).toContain(T("ai.hayvanSahibi.oneri.tespitYok"));
    expect(govdeMetni()).not.toContain(T("ai.hayvanSahibi.klinigiAra"));
  });
});

describe("hekim (VM) yorum bandı — aynı tablo", () => {
  it.each([
    [1, "ai.fgs.agriYok.baslik"],
    [3, "ai.fgs.hafif.baslik"],
    [6, "ai.fgs.orta.baslik"],
    [7, "ai.fgs.siddetli.baslik"],
  ])("FGS %s → %s (sunucu bandı)", async (puan, anahtar) => {
    await analizEt("veterinarian", "ai.modul.yuzAgrisi.ad", "ai.ortak.dosyaSec", foto("V"), "ai.fgs.analiziBaslat", "/ai/vision/landmark", [
      { status: "success", detected: true, fgs_total: puan, nokta_gorunurlugu_dogrulanmadi: false },
    ]);
    expect(govdeMetni()).toContain(T(anahtar, { s: puan }));
  });
});
