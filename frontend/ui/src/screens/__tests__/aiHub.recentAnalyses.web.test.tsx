/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * "Son analiz" yerleri: araştırma listesi (hub'ın altı), modülün yan sütunu ("Boncuk · son analiz") ve ev sahibinin sayfası. Modül adı
 * kayıttaki kimlikten okunur (kısa ad); tanınmayan eski modül kendi adıyla yazar. Eksik özet / tarih boşluk bırakmaz, uydurulmaz.
 * GENİŞ EKRAN (telefonda araştırma listesi yoktur). GERÇEK: AiHubScreen, useRecentAnalyses, RecentAnalyses. SAHTE en alt katta (KP3_aiHubWebRig).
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
let mockHastaNo = 95000;
const mockGit: string[] = [];
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner", isExpert: mockKip === "veterinarian", isResearcher: mockKip === "researcher" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigateTo: (yer: string) => mockGit.push(`git:${yer}`), gecmisSekmesiIste: (sekme: string) => mockGit.push(`sekme:${sekme}`),
    selectedPatient: { id: `ra-${mockHastaNo}`, name: `Boncuk-${mockHastaNo}` },
  }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("@/hooks/useResponsive", () => {
  const gercek = jest.requireActual("@/hooks/useResponsive");
  return { ...gercek, useResponsive: () => ({ ...gercek.useResponsive(), isCompact: false, width: 1440, height: 900, contentWidth: 1100, shellKind: "sidebar" }) };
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
import { tarihMetni } from "@/utils/dateFormat";
import { getDocumentAsync } from "expo-document-picker";
import { sonAnalizOzeti } from "@/utils/lastResult";
import { ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

let s: Sahne;
let kayitlar: object[] = [];
let yanitlar: Record<string, object> = {};
beforeEach(async () => {
  mockHastaNo += 1;
  mockGit.length = 0;
  yanitlar = {};
  webKur((yol, _govde, yontem) => (yontem === "GET" && yol.startsWith("/ai/log") ? [200, { status: "success", data: kayitlar }] : yanitlar[yol] ? [200, yanitlar[yol]] : undefined));
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  webSok();
});

const ZAMAN = "2026-12-20 10:00:00";
const kayit = (id: number, ek: object) => ({ id, created_at: ZAMAN, operator_email: "dr@klinik.com", patient_name: `Boncuk-${mockHastaNo}`, patient_uuid: `ra-${mockHastaNo}`, ...ek });
const metin = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? null;

it("araştırma: son analizler modülün kısa adıyla; eski modül kendi adıyla; 'Tümü' Geçmiş'in yapay zekâ sekmesini açar", async () => {
  mockKip = "researcher";
  kayitlar = [
    kayit(3, { module_id: "em_petri", module_label: "Petri Kuyu Analizi", result_summary: "6 kuyu (1 kanser)" }),
    kayit(2, { module_id: "eski_model", module_label: "Eski Model", result_summary: "tamam" }),
  ];
  await ekraniCiz(s);
  await s.bosalt(6);
  expect(metin("son-analizler")).toContain(T("ai.modul.petriKuyu.ad"));
  expect(metin("son-analizler")).not.toContain("Petri Kuyu Analizi");
  expect(metin("son-analizler")).toContain("Eski Model");
  await metneBas(s, T("ai.gecmis.tumu"));
  expect(mockGit).toEqual(["sekme:yapayZeka", "git:gecmis"]); // sekme isteği gezinmeden ÖNCE
});

it("araştırma: hiç analiz yokken 'Nasıl çalışır' tek başına bütün genişlikte; boş liste ve boş sütun yok", async () => {
  mockKip = "researcher";
  kayitlar = [];
  await ekraniCiz(s);
  await s.bosalt(6);
  expect(metin("son-analizler")).toBeNull();
  expect(document.body.textContent).toContain(T("ai.hub.nasilCalisir"));
});

it("hekim: açık modülün yanında hayvanın son sonuçları, adı ayraçsız kısa biçimde ('Yüz Ağrısı')", async () => {
  mockKip = "veterinarian";
  kayitlar = [kayit(5, { module_id: "landmark", module_label: "Yüz Ağrısı Skoru (FGS)", result_summary: "FGS 2/10" })];
  await ekraniCiz(s);
  await etiketeBas(s, T("ai.modul.termal.ad"));
  await s.bosalt(6);
  const kisa = T("ai.modul.yuzAgrisi.ad").replace(/ \(.*\)$/, "");
  expect(kisa).not.toBe(T("ai.modul.yuzAgrisi.ad"));
  expect(metin("son-analizler")).toContain(T("ai.hayvanSahibi.sonAnaliz", { ad: `Boncuk-${mockHastaNo}` }));
  expect(metin("son-analizler")).toContain(`${tarihMetni(ZAMAN)} · ${kisa}FGS 2/10`);
});

describe("ev sahibi: 'son analiz' paneli", () => {
  async function ac(ek: object) {
    mockKip = "pet_owner";
    kayitlar = [kayit(7, ek)];
    await ekraniCiz(s);
    await s.bosalt(6);
    return metin("pet-son-analiz")!.replace(T("ai.hayvanSahibi.sonAnaliz", { ad: `Boncuk-${mockHastaNo}` }), "");
  }

  it.each([["1", "agriYok"], ["2", "hafif"], ["7,5", "agri"]])("KRİTİK: ağrı puanı %s → sade cümle, puan yanında; ham 'FGS' yazmaz", async (puan, ozet) => {
    const g = await ac({ module_id: "landmark", module_label: "Yüz Ağrısı Skoru (FGS)", result_summary: `FGS ${puan}/10 — kayıt`, result_detail: { nokta_gorunurlugu_dogrulanmadi: false } });
    expect(g).toBe(`${T(`ai.hayvanSahibi.ozet.${ozet}`)}${tarihMetni(ZAMAN)} · ${T("ai.hayvanSahibi.yuzBaslik")}${puan} / 10`);
  });

  it("özetsiz kayıt: başlık sorunun kendisi, altında yalnız tarih; puan yok", async () => {
    expect(await ac({ module_id: "cat_sound", module_label: "Kedi Sesi", result_summary: null })).toBe(`${T("ai.tanitim.ses.baslik")}${tarihMetni(ZAMAN)}`);
  });

  it("tarihsiz ve tanınmayan modül: kaydın kendi adı; boş ayraç kalmaz", async () => {
    expect(await ac({ module_id: "eski", module_label: "Eski Modül", result_summary: "sonuç", created_at: null })).toBe("sonuçEski Modül");
  });
});

describe("GK6 YENİ-B8 — araştırmada 'son analiz' sonuç ekranının başlığını yazar (kaydın ham özetini değil)", () => {
  const kuyu = (label: string) => ({ label, well_id: label });
  const tas = (conf: number) => ({ class_name: "Kidney Stone", conf, bbox_xyxy: [0, 0, 10, 10] });
  // [modül, uç, yanıt, başlık, eskiden kartta yazan ham özet]
  const MODULLER: [string, string, object, string, string][] = [
    ["bobrekHastaligi", "/ai/disease/kidney", { label: "ckd", prob_pct: 100 }, "Kronik böbrek hastalığı olası", "Kronik Böbrek Hastalığı (KBH) var %100"],
    ["bobrekHastaligi", "/ai/disease/kidney", { label: "notckd", prob_pct: 4 }, "Sağlıklı görünüyor", "%4"],
    ["bobrekPatoloji", "/ai/vision/histopath", { top_1_class: "grade3", top_1_prob: 0.45, top_k: [{ class: "grade3", prob: 0.45 }] }, "Derece 3", "%45"],
    ["bobrekCt", "/ai/vision/kidney_ct", { n_detections: 2, class_counts: { "Kidney Stone": 1, Kidney: 1 }, detections: [tas(0.81)] }, "Böbrek taşı bulgusu", "taş:1 kist:0"],
    ["bobrekCt", "/ai/vision/kidney_ct", { n_detections: 1, class_counts: { "Kidney Stone": 1, Kidney: 1 }, detections: [tas(0.31)] }, "Olası böbrek taşı", "taş:1 kist:0"],
    ["bobrekRna", "/ai/rna/kidney", { n_patients: 2, predictions: [{ patient_id: "P1", prediction: "KIRC", confidence: 0.9 }, { patient_id: "P2", prediction: "Normal", confidence: 0.8 }] }, "1/2 örnekte KIRC işareti", "2 örnek"],
    ["petriKuyu", "/ai/vision/em_petri", { success: true, method: "plate_grid", n_wells: 2, n_cancer: 1, n_healthy: 1, wells: [kuyu("cancer"), kuyu("healthy")], pemf_kapisi: { varsayimlar: [{ kod: "kanser_esikleri", metin: "" }] } },
      "2 kuyu · 1 olası kanser, 1 sağlıklı (kontrol kuyusu olmadan — doğrulanmamış)", "2 kuyu (1 kanser)"],
    ["fantomTumor", "/ai/vision/em_fantom", { success: true, method: "aruco_pnp", n_tumor: 2, tumor_regions: [] }, "2 tümör odağı", "2 tümör"], // ham özet başlığın da başı
    ["yaraKapanma", "/ai/vision/scratch", { n_cells: 120, closure: { closure_pct: 42.35, mean_gap_um: 300, max_gap_um: 500, gap_area_mm2: 1 } }, "Kapanma %42,35", "120 hücre"],
  ];

  it.each(MODULLER)("KRİTİK %s (%s): modülün yanı, ilk ekran, Hastalar kartı ve sonuç ekranı aynı başlık", async (modul, uc, yanit, baslik, hamParca) => {
    mockKip = "researcher";
    kayitlar = [];
    yanitlar = { [uc]: { status: "success", ...yanit } };
    await ekraniCiz(s);
    await etiketeBas(s, T(`ai.modul.${modul}.ad`));
    if (modul === "bobrekHastaligi") {
      for (const [i, k] of ["al", "bp", "bgr", "sc", "hemo", "bu"].entries()) await s.yaz(T(`ai.ckd.alan.${k}`), String(i + 1));
    } else if (modul === "yaraKapanma") {
      (getDocumentAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: URL.createObjectURL(new Blob(["Y"], { type: "image/png" })), name: "yara.png" }] });
      await metneBas(s, T("ai.scratch.dosyaSec"));
    } else {
      web.dosyaSiradaki = modul === "bobrekRna" ? new File(["id,g1\nP1,1\n"], "rna.csv", { type: "text/csv" }) : new File(["F"], "secilen.jpg", { type: "image/jpeg" });
      await metneBas(s, T(modul === "bobrekRna" ? "ai.rna.csvSec" : "ai.ortak.dosyaSec"));
    }
    await s.bosalt(4);
    await metneBas(s, T("ai.fgs.analiziBaslat"));
    await s.bosalt(6);
    expect(document.querySelector('[data-testid="ai-sonuc"]')!.textContent).toContain(baslik);
    const ozet = modul === "bobrekPatoloji" ? `${baslik} · güven düşük` : baslik; // göz T3-13: %45 derece özette de uyarılı
    expect(document.querySelector('[data-testid="patoloji-guven-dusuk"]') !== null).toBe(modul === "bobrekPatoloji");

    const g = postlar("/ai/log")[0].govde as Record<string, unknown>;
    expect(g.summary).toContain(hamParca); // kayda yazılan özet DEĞİŞMEZ (veri)
    kayitlar = [kayit(1, { module_id: g.module_id, module_label: g.module, result_summary: g.summary, result_detail: g.result_detail })];
    const ad = T(`ai.modul.${modul}.ad`).replace(" (Scratch)", ""); // Geçmiş'teki kısa ad
    await etiketeBas(s, T(`ai.modul.${modul === "bobrekCt" ? "petriKuyu" : "bobrekCt"}.ad`)); // başka modül açılınca: yanında "son analiz"
    await s.bosalt(6);
    const yandaki = metin("son-analizler");
    expect(yandaki).toContain(`${tarihMetni(ZAMAN)} · ${ad}${ozet}`);
    await s.sok();
    s = new Sahne();
    await ekraniCiz(s); // Analizler'in ilk ekranı: "Son analizler"
    await s.bosalt(6);
    expect(metin("son-analizler")).toContain(`${ad}Boncuk-${mockHastaNo} · ${ozet}`);
    if (!baslik.startsWith(hamParca)) expect(`${yandaki}${metin("son-analizler")}`.split(baslik).join("")).not.toContain(hamParca); // başlığın kendisinde «1/2 örnekte» geçer
    expect(sonAnalizOzeti(kayitlar[0] as never)).toBe(`${tarihMetni(ZAMAN)} · ${ozet}`);
  });
});
