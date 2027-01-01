/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * B6 — UX-015 · UX-055 (istem 136B G5b-4a). ÖLÇÜLEN (yayin 464f3193): hastalık tahmini İngilizce ham adla ("Gastroenteritis · %100 …
 * Intestinal Parasites"), kesinlik izlenimi veren yüzdeyle; "karar sürükleyen: yaş ↑, ateş ↑" — kullanıcının GİRMEDİĞİ (varsayılan
 * normal değerle doldurulan) vitaller de sürükleyen listesinde, kayda / PDF'e de gidiyordu; ev sahibi ekranında teknik "Kararı
 * sürükleyenler" satırı vardı.
 * SÖZLEŞME: hastalık adı arayüz dilinde (ai.deger.*); başlıkta yüzde yerine nitel olasılık (`guvenBandi`: ≥ %90 çok olası · ≥ %70 olası ·
 * altı düşük olasılık); "N belirtiyle sınırlı tahmin" notu; girilmeyen vital sürükleyen listesinde YOK (ekran + kayıt); ev sahibinde
 * sürükleyen satırı gizli (UX-055). Yüzdeler "Tüm olasılıklar" listesinde AYNEN.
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
import { ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";
import { belirtiDugmeleri } from "@/utils/diseaseSymptoms";
import ORNEK from "./__fixtures__/symptomRecord.A8.json";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);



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
const belirtiler = (): string[] => belirtiDugmeleri(false).map((b) => b.ad);
/** "Kararı sürükleyenler: …" satırının metni (kart metninde başlıktan "Seçilen N belirti" notuna dek). */
const driversLine = (body: string): string => {
  const head = T("ai.xai.kararSurukleyenler", { metin: "" }).trim();
  expect(body).toContain(head);
  return body.slice(body.indexOf(head) + head.length).split("Seçilen ")[0];
};
/** /ai/log'a giden son kaydın gövdesi (dizge). */
const sonKayitOzeti = () => {
  const k = postlar("/ai/log");
  return k.length ? JSON.stringify(k[k.length - 1].govde) : "";
};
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


const XAI = { disease: "Gastroenteritis", top_features: [
  { feature: "Age", attribution: -0.3 }, { feature: "Vomiting_bin", attribution: 0.5 }, { feature: "Body_Temperature", attribution: 0.2 },
] };

describe("UX-015 — hekim hastalık kartı", () => {
  it("KRİTİK: ad arayüz dilinde, başlıkta nitel olasılık (yüzde yok); liste yüzdeleri tam sayı", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.95 }, { disease: "Intestinal Parasites", probability: 0.03 }], xai: XAI });
    const g = govdeMetni();
    expect(g).toContain(`${T("ai.ortak.sonuc")}Gastroenterit${T("ai.hastalik.sonuc.enOlasi", { olasilik: T("ai.hastalik.olasilik.cokOlasi") })}`);
    expect(g).not.toContain("Gastroenteritis");
    expect(rowLabels("hastalik-olasiliklar")).toEqual([`Gastroenterit ${T("ai.ortak.yuzde", { deger: "95" })}`, expect.stringMatching(/ %3$/)]);
  });
  it.each([[0.75, "ai.hastalik.olasilik.olasi"], [0.5, "ai.hastalik.olasilik.dusuk"]])("olasılık %s → %s", async (p, anahtar) => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: p }] });
    expect(govdeMetni()).toContain(`${T("ai.ortak.sonuc")}Gastroenterit${T("ai.hastalik.sonuc.enOlasi", { olasilik: T(anahtar) })}`);
  });
  it("'N belirtiyle sınırlı tahmin' notu (seçilen belirti sayısı)", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }] });
    expect(govdeMetni()).toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: 2 }));
  });
  it("KRİTİK (2.4.5 göz R2-9): bütün belirtiler seçiliyken 'daha fazla belirti ekleyin' yazmaz; biri eksikken yazar", async () => {
    const yanit = { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }] };
    await teshis(yanit);
    const cipler = [...document.querySelectorAll('[role="button"],[role="checkbox"]')].filter((e) => belirtiler().includes(e.textContent ?? ""));
    expect(cipler.length).toBe(belirtiler().length);
    const kalan = cipler.filter((e) => !["İştah Kaybı", "Kusma"].includes(e.textContent!)).map((e) => e.textContent!);
    for (const ad of kalan.slice(0, -1)) await metneBas(s, ad);
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
    expect(govdeMetni()).toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: belirtiler().length - 1 }));
    await metneBas(s, kalan[kalan.length - 1]);
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
    expect(govdeMetni()).not.toContain(T("ai.hastalik.sonuc.sinirliBelirti", { n: belirtiler().length }));
    expect(govdeMetni()).toContain(T("ai.hastalik.sonuc.yuzdeNotu"));
  });
  it("KRİTİK: GİRİLMEYEN vital (yaş, ateş boş) sürükleyen listesinde YOK — ekranda ve kayıtta; girilen belirti KALIR", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: XAI });
    const g = govdeMetni();
    expect(g).toContain(T("ai.hastalik.semptom.kusma"));
    // 2.4.5 #18: yön okla değil sözle; ne destekleyenlerde ne "Karşı yönde" listesinde.
    for (const absent of ["hasta.form.yasEtiketi", "ai.hastalik.form.ates"]) expect(driversLine(g)).not.toContain(T(absent));
    const kayit = sonKayitOzeti();
    expect(kayit).toContain("Vomiting_bin");
    expect(kayit).not.toContain("\"Age\"");
    expect(kayit).not.toContain("Body_Temperature");
  });
});

describe("UX-015 — girilen vital", () => {
  // YENİ-A8: formda olmayan değeri kullanıcı girmemiştir; ham adı da ekrana düşmez (rapor da yazmaz: `ai_report_items._etkileyen_belirtiler`).
  it("formda karşılığı olmayan özellik yazılmaz; başka etken yoksa satır hiç yok", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: { disease: "Gastroenteritis", top_features: [{ feature: "Hydration_Index", attribution: 0.4 }] } });
    expect(govdeMetni()).toContain("Gastroenterit");
    expect(govdeMetni()).not.toContain("Hydration_Index");
    expect(govdeMetni()).not.toContain(T("ai.xai.kararSurukleyenler", { metin: "" }).trim());
  });
  it("KARŞIT: GİRİLEN vitaller (yaş · kilo · nabız · ateş · süre) sürükleyen listesinde KALIR", async () => {
    mockKip = "veterinarian";
    ozel = (y) => (y === "/ai/disease" ? [200, { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: { disease: "Gastroenteritis", top_features: [
      { feature: "Age", attribution: 0.1 }, { feature: "Weight", attribution: 0.1 }, { feature: "Heart_Rate", attribution: 0.1 },
      { feature: "Body_Temperature", attribution: 0.1 }, { feature: "Duration_days", attribution: 0.1 },
    ] } }] : undefined);
    await ekraniCiz(s);
    await etiketeBas(s, T("ai.modul.hastalik.ad"));
    for (const [k, v] of [["hasta.form.yasEtiketi", "5"], ["hasta.form.kiloEtiketi", "4.2"], ["ai.hastalik.form.nabizEtiketi", "150"],
      ["ai.hastalik.form.atesEtiketi", "39.1"], ["ai.hastalik.form.sureEtiketi", "2"]] as const) await s.yaz(T(k), v);
    await metneBas(s, "İştah Kaybı");
    await metneBas(s, "Kusma");
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
    const g = driversLine(govdeMetni());
    for (const k of ["hasta.form.yasEtiketi", "ai.hastalik.form.kilo", "ai.hastalik.form.nabiz", "ai.hastalik.form.ates", "ai.hastalik.ozellik.sikayetSuresi"]) {
      expect(g).toContain(T(k));
    }
  });
  it("sunucu XAI'si özellik listesi taşımıyorsa satır gizli (çökme yok)", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: { disease: "Gastroenteritis" } });
    expect(govdeMetni()).toContain("Gastroenterit");
    expect(govdeMetni()).not.toContain(T("ai.xai.kararSurukleyenler", { metin: "" }).trim().slice(0, 12));
  });
});

describe("UX-055 — ev sahibi", () => {
  it("KRİTİK: ev sahibi ekranında 'Kararı sürükleyenler' satırı GİZLİ; hekimde VAR", async () => {
    mockKip = "pet_owner";
    ozel = (y) => (y === "/ai/disease" ? [200, { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: XAI }] : undefined);
    await ekraniCiz(s);
    await openSection("belirti");
    await metneBas(s, "İştah Kaybı");
    await metneBas(s, "Kusma");
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
    expect(postlar("/ai/disease")).toHaveLength(1);
    expect(govdeMetni()).toContain("Gastroenterit");
    expect(govdeMetni()).not.toContain(T("ai.xai.kararSurukleyenler", { metin: "" }).trim().slice(0, 12));
  });
  it("KARŞIT: hekimde sürükleyen satırı VAR", async () => {
    await teshis({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }], xai: XAI });
    expect(govdeMetni()).toContain(T("ai.xai.kararSurukleyenler", { metin: "" }).trim().slice(0, 12));
  });
});

describe("GK6 YENİ-A8 — seçilmeyen belirti etken diye yazılmaz", () => {
  /** Belirtileri seçip değerlendirir → etken satırı (yoksa null) ve Geçmiş'e yazılan kayıt. */
  async function degerlendir(kip: "pet_owner" | "veterinarian", belirtiler: string[], yanit: object) {
    mockKip = kip;
    ozel = (y) => (y === "/ai/disease" ? [200, yanit] : undefined);
    await ekraniCiz(s);
    if (kip === "pet_owner") await openSection("belirti");
    else await etiketeBas(s, T("ai.modul.hastalik.ad"));
    for (const b of belirtiler) await metneBas(s, b);
    await metneBas(s, T("ai.hastalik.teshisiBaslat"));
    await s.bosalt(6);
    const bas = [T("ai.xai.enCokEtkileyen", { metin: "" }).trim(), T("ai.xai.kararSurukleyenler", { metin: "" }).trim()];
    const satir = Array.from(document.querySelectorAll("*")).filter((e) => !e.children.length && bas.some((b) => (e.textContent ?? "").startsWith(b)));
    expect(satir.length).toBeLessThan(2);
    expect(govdeMetni()).toContain("Gastroenterit");
    return { satir: satir[0]?.textContent ?? null, kayit: postlar("/ai/log")[0].govde as Record<string, unknown> };
  }

  it.each([
    ["pet_owner", "En çok etkileyen: İshal, Kusma"],
    ["veterinarian", "Kararı sürükleyenler: İshal, Kusma · Karşı yönde: İştah kaybı"],
  ] as const)("KRİTİK (%s): satırda yalnız seçilen üç belirti; Geçmiş'e yazılan ve PDF'i besleyen liste de aynı", async (kip, beklenen) => {
    const { satir, kayit } = await degerlendir(kip, ["İştah Kaybı", "Kusma", "İshal"], ORNEK.yanit);
    expect(satir).toBe(beklenen);
    expect(kayit).toMatchObject({ mode: kip, ...ORNEK.kayit, result_detail: expect.anything() });
    expect(kayit.result_detail).toEqual(ORNEK.kayit.result_detail);
  });

  it.each(["pet_owner", "veterinarian"] as const)("%s: seçilenlerin hiçbiri etkileyenler arasında değilse satır yazılmaz", async (kip) => {
    const { satir, kayit } = await degerlendir(kip, ["Öksürük", "Hapşırma"], ORNEK.yanit);
    expect(satir).toBeNull();
    expect((kayit.result_detail as { xai: object }).xai).toEqual({ disease: "Gastroenteritis", top_features: [] });
  });

  it("ev sahibi etkeni bastığı düğmenin adıyla okur", async () => {
    const deri = T("ai.hastalik.semptom.sahip.deriLezyonlari");
    const top_features = [{ feature: "Skin_Lesions_bin", attribution: 0.4 }, { feature: "Lameness_bin", attribution: 0.2 }];
    expect((await degerlendir("pet_owner", [deri, "Topallık"], { ...ORNEK.yanit, xai: { top_features } })).satir).toBe(`En çok etkileyen: ${deri}, Topallık`);
  });
});
