/**
 * @jest-environment jsdom
 */
/**
 * KP-8 · src/screens/AiHubScreen.tsx · WEB — Hastalık modülü sonuç gösterimi kalan dallar (düzenek KP8-AiHub-resultPaths2 ile AYNI):
 *  - Hiçbir hastalık eşleşmezse "eşleşme yok" yorumu; AI kaydı "Belirgin sonuç yok".
 *  - En olası hastalık %60'ın altındaysa yorum UYARI değil BİLGİ tonunda ve "birden çok olasılık" der; olasılık satırları %30–60 SARI,
 *    %30 altı soluk.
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
let mockYas: string | undefined;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp3h-${mockHastaNo}`, name: `Tekir-${mockHastaNo}`, age: mockYas } }),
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

import { AccessibilityInfo } from "react-native";
import i18n from "i18next";
import { openSection } from "./aiHubNavigationWeb";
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
/** Metni TAM olarak `m` olan eleman sayısı (D çubuğu etiketi "D1" — açıklamadaki "D1–D7" sayılmaz). */
const tamMetinSayisi = (m: string) =>
  Array.from(document.querySelectorAll("*")).filter((e) => e.children.length === 0 && (e.textContent || "").trim() === m).length;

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
const ses = () => new File(["SES"], "miyav.mp3", { type: "audio/mpeg" });
const csv = () => new File(["patient_id,g1\nP1,1\n"], "rna.csv", { type: "text/csv" });
/** /ai/log'a giden son kaydın gövdesi (dizge). */
const sonKayitOzeti = () => {
  const k = postlar("/ai/log");
  return k.length ? JSON.stringify(k[k.length - 1].govde) : "";
};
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



async function teshis(yanit: unknown) {
  mockKip = "veterinarian";
  ozel = (y) => (y === "/ai/disease" ? [200, yanit] : undefined);
  await ekraniCiz(s);
  await etiketeBas(s, T("ai.modul.hastalik.ad"));
  await metneBas(s, "İştah Kaybı");
  await metneBas(s, "Kusma");
  await metneBas(s, T("ai.hastalik.teshisiBaslat"));
  await s.bosalt(6);
  expect(postlar("/ai/disease")).toHaveLength(1);
}

// UX-069 (B6, G5b-4a): eşleşme yoksa kayıt YAZILMAZ (eskiden "Belirgin sonuç yok" kaydı)
it.each([["2 yıl", 2], ["6 ay", 0.5], ["2.5", 2.5]])("Y806: kayıtta «%s» yazan yaş forma dolu gelir, teşhise %s gider", async (recorded, sent) => {
  mockYas = recorded;
  await teshis({ status: "success", results: [] });
  mockYas = undefined;
  expect(postlar("/ai/disease")[0].govde).toMatchObject({ age: sent });
});

it("eşleşme yok → 'eşleşme yok' yorumu; kayıt YAZILMAZ", async () => {
  await teshis({ status: "success", results: [] });
  expect(govdeMetni()).toContain(T("ai.hastalik.sonuc.eslesmeYok"));
  expect(postlar("/ai/log")).toHaveLength(0);
});

it("en olası < %60 → 'birden çok'; ilk sıradaki kalın ve koyu, sonraki soluk; çubuklar yüzdeleri kadar", async () => {
  await teshis({ status: "success", results: [{ disease: "KP8-A", probability: 0.5 }, { disease: "KP8-B", probability: 0.2 }] });
  const g = govdeMetni();
  expect(g).toContain(T("ai.hastalik.sonuc.birdenCok", { disease: "KP8-A", olasilik: T("ai.hastalik.olasilik.dusuk") })); // UX-015: nitel
  const satirlar = Array.from(document.querySelectorAll('[data-testid="hastalik-olasiliklar"] > [aria-label]'));
  expect(satirlar.map((e) => e.getAttribute("aria-label"))).toEqual([`KP8-A ${T("ai.ortak.yuzde", { deger: "50" })}`, `KP8-B ${T("ai.ortak.yuzde", { deger: "20" })}`]);
  expect(satirlar.map((e) => e.querySelector('[style*="width: 50%"], [style*="width: 20%"]')?.getAttribute("style"))).toEqual([expect.stringContaining("50%"), expect.stringContaining("20%")]);
  expect(renk("KP8-A")).toBe(hex(colors.text));
  expect(renk("KP8-B")).toBe(hex(colors.textSecondary));
});

describe("GK6 YENİ-C1 — Hastalık'ta analiz hatası öteki modüllerdeki gibi kalıcı kutuda durur", () => {
  const kutu = () => document.querySelector('[data-testid="analiz-hata-kutusu"]')?.textContent ?? "";
  const bildirim = () => document.querySelector('[role="alert"]')?.textContent ?? "";
  const NE_YAPMALI = () => T("ai.hataKutusu.neYapmali");
  async function hatali(yanit: unknown) {
    await i18n.changeLanguage("tr");
    ozel = (y) => (y === "/ai/disease" ? yanit : undefined);
    await ekraniCiz(s);
    if (mockKip === "pet_owner") await openSection("belirti");
    else await etiketeBas(s, T("ai.modul.hastalik.ad"));
    await metneBas(s, "İştah Kaybı");
    await metneBas(s, "Kusma");
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
  }

  it.each(["veterinarian", "pet_owner"] as const)("KRİTİK %s: model paketi yok (503) → yalnız sunucunun cümlesi, kutuda; 'Sunucu Hatası' başlığı ve genel öğüt yok; [Tekrar dene] yeniden sorar", async (kip) => {
    const ILETI = "Bu analiz için bir bölüm daha kurulmalı."; // metin sunucunun; ekran ona bakmaz
    mockKip = kip;
    const okunan = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    await hatali([503, { detail: ILETI }]);
    expect(okunan.mock.calls.flat()).toEqual([ILETI]); // hemen ezilen "Sunucu Hatası: …" balonu ekran okuyucuya da okunmaz
    okunan.mockRestore();
    expect(kutu()).toContain(ILETI);
    expect(kutu()).not.toContain(NE_YAPMALI());
    expect(bildirim()).toBe(ILETI);
    expect(govdeMetni()).not.toContain(T("ortak.hata.sunucuHatasi"));
    expect(sonKayitOzeti()).toBe("");
    ozel = (y) => (y === "/ai/disease" ? [200, { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }] }] : undefined);
    await metneBas(s, T("ai.hataKutusu.tekrarDene"));
    await s.bosalt(6);
    expect(postlar("/ai/disease")).toHaveLength(2);
    expect(kutu()).toBe("");
    expect(sonKayitOzeti()).toContain("Gastroenterit");
  });

  it("gerekçesiz hata (500, boş gövde): genel cümle + genel öğüt", async () => {
    mockKip = "veterinarian";
    await hatali([500, {}]);
    expect(kutu()).toContain(T("ai.hata.teshisSirasinda") + NE_YAPMALI());
    expect(bildirim()).toBe(T("ai.hata.teshisSirasinda"));
  });

  it("KRİTİK yanıt gelmedi: kutu yine durur; zaman aşımı bildirimi genel cümleyle EZİLMEZ, ağ kopmasında genel cümle bildirilir (öteki modüllerle aynı)", async () => {
    mockKip = "veterinarian";
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    await hatali({ hata: Object.assign(new Error("aborted"), { name: "AbortError" }) });
    expect(kutu()).toContain(T("ai.hata.teshisSirasinda") + NE_YAPMALI());
    expect(bildirim()).toContain(T("ortak.hata.zamanAsimiGovde"));
    await s.sok();
    s = new Sahne();
    mockHastaNo += 1;
    await hatali({ hata: new TypeError("Failed to fetch") });
    expect(kutu()).toContain(T("ai.hata.teshisSirasinda"));
    expect(bildirim()).toBe(T("ai.hata.teshisSirasinda"));
  });
});
