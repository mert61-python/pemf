// Author: mertaygn, cglrgrkn
/**
 * BG39 · BG41 · BG42 · BG47 (gerçek kullanıcı denemesi, GK2) — ev sahibinin ön değerlendirme ekranı günlük dilde:
 *  · ses sonucu sağlık güvencesi vermez, kesin olmadığını söyler (BG39);
 *  · görüntü türü reddi ne yapılacağını söyler, uzman dili yok; ileti ekranda BİR kez (BG41);
 *  · örtülü yüz uyarısı ve puan adı günlük dilde (BG42);
 *  · belirti sonucu yüzde yerine nitel, hastalık adının yanında açıklaması var; geçersiz girişte eski sonuç kalkar (BG47).
 * Hekim ekranı AYNEN (KARŞIT testler).
 */
let mockMode: "veterinarian" | "pet_owner" = "pet_owner";
let mockHastaNo = 39000;
const mockTost = jest.fn();
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiPost: (...a: unknown[]) => mockPost(...a),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(), selectedPatient: { id: `bg39-${mockHastaNo}`, name: "Pamuk" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async () => ({ uri: "file:///k.jpg", base64: "UEFN" })) }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///m.m4a", name: "m.m4a" }] })) }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VT") }));

import { readFileSync } from "fs";
import { resolve } from "path";
import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { openSection, rowLabels } from "./aiHubNavigation";
import { hastalikAciklamasi } from "@/utils/diseaseHint";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const sunucuMetni = (dil: string, yol: string): string =>
  yol.split(".").reduce((d: any, k) => d[k], JSON.parse(readFileSync(resolve(__dirname, `../../../../../backend/server/src/pemf_backend/i18n/${dil}.json`), "utf-8")));
type Ekran = ReturnType<typeof render>;
// Ürünün `Button`'ı 400 ms içindeki ikinci basışı yutar (Date.now) → her basıştan önce saat ileri alınır (gerçek bekleme yok).
let kayma = 0;
const gercekSimdi = Date.now.bind(Date);
let yanitlar: Record<string, { veri: unknown; durum?: number; basliklar?: Record<string, string> }> = {};

beforeEach(async () => {
  mockMode = "pet_owner"; mockHastaNo += 1; mockTost.mockClear(); yanitlar = {};
  mockPost.mockReset().mockResolvedValue({ status: "error" });
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///p.jpg" }] });
  jest.spyOn(Date, "now").mockImplementation(() => gercekSimdi() + kayma);
  global.fetch = jest.fn(async (url: unknown) => {
    const y = yanitlar[Object.keys(yanitlar).find((k) => String(url).endsWith(k)) ?? ""] ?? { veri: { status: "success", data: [] } };
    const durum = y.durum ?? 200;
    return { ok: durum < 400, status: durum, json: async () => y.veri, text: async () => "", headers: { get: (ad: string) => y.basliklar?.[ad] ?? "application/json" } };
  }) as unknown as typeof fetch;
  await act(async () => { await i18n.changeLanguage("tr"); });
});
afterEach(() => { (Date.now as unknown as jest.SpyInstance).mockRestore(); });
afterAll(async () => { await i18n.changeLanguage("tr"); });

async function bosalt(n = 8) { for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); }); }
async function bas(u: Ekran, metin: string) {
  kayma += 1000;
  const hepsi = u.getAllByText(metin);
  await act(async () => { fireEvent.press(hepsi[hepsi.length - 1]); });
  await bosalt();
}
async function ekran() { const u = render(<AiHubScreen />); await bosalt(); return u; }
async function fotograf(veri: unknown, durum = 200, basliklar?: Record<string, string>) {
  yanitlar["/ai/vision/landmark"] = { veri, durum, basliklar };
  const u = await ekran();
  fireEvent.press(u.getByTestId("pet-galeri"));
  await bosalt();
  return u;
}
async function ses(veri: unknown, durum = 200) {
  yanitlar["/ai/sound/cat"] = { veri, durum };
  const u = await ekran();
  openSection(u, "ses");
  await bas(u, T("ai.ses.sesYukle"));
  await bas(u, T("ai.ses.sesiAnalizEt"));
  return u;
}

describe("BG39 — ses sonucu", () => {
  it.each(["tr", "en"])("KRİTİK (%s): keyifli ses sağlık güvencesi vermez; ön değerlendirme olduğu yazar", async (dil) => {
    await act(async () => { await i18n.changeLanguage(dil); });
    const u = await ses({ status: "success", top_1_class: "Happy", top_1_prob: 0.9 });
    expect(u.queryByText(T("ai.ses.oneri.mutlu.metin"))).not.toBeNull();
    expect(T("ai.ses.oneri.mutlu.metin")).not.toMatch(/yolunda|kendini iyi|feeling well|everything|all is well/i);
    expect(u.getByTestId("pet-ses-on-degerlendirme").props.children).toBe(T("ai.ses.onDegerlendirmeNotu"));
    expect(T("ai.ses.onDegerlendirmeNotu")).toMatch(dil === "tr" ? /kesin tanı değildir.*veterinerinize danışın/ : /not a definite diagnosis.*consult your vet/);
  });
  it.each([["net olmayan ses", { top_1_class: "Fighting", top_1_prob: 0.4, guvenilir: false }], ["tanınmayan sınıf", { top_1_class: "Yeni", top_1_prob: 0.9 }]])(
    "%s → not yine durur", async (_ad, veri) => {
      expect((await ses({ status: "success", ...veri })).queryByTestId("pet-ses-on-degerlendirme")).not.toBeNull();
    });
  it("KARŞIT: sonuç yokken not yok", async () => {
    expect((await ekran()).queryByTestId("pet-ses-on-degerlendirme")).toBeNull();
  });
});

describe("BG41 — görüntü reddi", () => {
  const ret = (dil: string) => sunucuMetni(dil, "ai.alan.uyusmuyor").replace("{{bekl}}", sunucuMetni(dil, "ai.alan.renkli")).replace("{{tespit}}", sunucuMetni(dil, "ai.alan.gri"));
  it.each(["tr", "en"])("KRİTİK (%s): SUNUCUNUN gerçek tür reddi ev sahibine 'renkli fotoğraf seçin' olur; ileti yalnız kutuda ve okunur", async (dil) => {
    await act(async () => { await i18n.changeLanguage(dil); });
    const u = await fotograf({ detail: ret(dil) }, 422, { "X-PEMF-Neden": "goruntu_turu" });
    const kutu = u.getByTestId("analiz-hata-kutusu");
    expect(within(kutu).getByText(T("ai.hayvanSahibi.renkliFotograf")).props.accessibilityRole).toBe("alert");
    expect(u.queryByText(/CT|röntgen|X-ray/)).toBeNull();
    expect(mockTost).not.toHaveBeenCalled();
  });
  it("KARŞIT: aynı metin başka kodla gelirse (karanlık fotoğraf) tür reddi sanılmaz: karar koda göredir", async () => {
    const u = await fotograf({ detail: ret("tr") }, 422, { "X-PEMF-Neden": "goruntu_karanlik" });
    expect(u.queryByText(T("ai.hayvanSahibi.renkliFotograf"))).toBeNull();
  });
  it("KARŞIT: başka ret AYNEN (termal görüntü, yüz yok); metin olmayan ayrıntı genel iletiye düşer", async () => {
    const termal = sunucuMetni("tr", "ai.alan.yuzTermal");
    expect((await fotograf({ detail: termal }, 422)).queryByText(termal)).not.toBeNull();
    mockHastaNo += 1;
    expect((await fotograf({ detail: [{ msg: "x" }] }, 422)).queryByText(T("ai.hata.teshisSirasinda"))).not.toBeNull();
  });
  it("KRİTİK: ses hatası da yalnız kutuda", async () => {
    const u = await ses({ detail: "Ses dosyası okunamadı, yeniden kaydedin." }, 422);
    expect(within(u.getByTestId("analiz-hata-kutusu")).getByText("Ses dosyası okunamadı, yeniden kaydedin.").props.accessibilityRole).toBe("alert");
    expect(mockTost).not.toHaveBeenCalled();
  });
});

describe("BG42 — puan ve örtülü yüz uyarısı", () => {
  it.each(["tr", "en"])("KRİTİK (%s): 'FGS' / 'model' / 'görünürlüğünü bildirmiyor' yok; ne yapılacağı yazar", async (dil) => {
    await act(async () => { await i18n.changeLanguage(dil); });
    const u = await fotograf({ status: "success", fgs_total: 1, detected: true, nokta_gorunurlugu_dogrulanmadi: true });
    const uyari = String(u.getByTestId("pet-fgs-nokta-uyarisi").props.children);
    expect(uyari).toBe(T("ai.hayvanSahibi.noktaUyarisi"));
    expect(u.queryByText(T("ai.hayvanSahibi.agriSkoru"))).not.toBeNull();
    expect(`${uyari} ${T("ai.hayvanSahibi.agriSkoru")}`).not.toMatch(/FGS|\bmodel|bildirmiyor|landmark/i);
  });
});

describe("BG47 — belirti sonucu", () => {
  const SONUC = { status: "success", results: [
    { disease: "Gastroenteritis", probability: 1 }, { disease: "Feline Panleukopenia", probability: 0.75 }, { disease: "Yeni Hastalık", probability: 0.1 },
  ] };
  const doldur = async (u: Ekran) => {
    await bas(u, T("ai.hastalik.semptom.kusma"));
    await bas(u, T("ai.hastalik.semptom.ishal"));
    await bas(u, T("ai.hastalik.teshisiBaslat"));
  };
  const belirti = async () => {
    mockPost.mockResolvedValue(SONUC);
    const u = await ekran();
    if (mockMode === "veterinarian") fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    else openSection(u, "belirti");
    await doldur(u);
    return u;
  };

  it("KRİTİK: ev sahibinde yüzde ve yüzde notu yok; olasılık sözle, tanınan her adın yanında günlük açıklama", async () => {
    const u = await belirti();
    expect(u.queryByText(T("ai.hastalik.sonuc.uzmanAdi", { disease: "Gastroenterit", olasilik: T("ai.hastalik.olasilik.cokOlasi") }))).not.toBeNull();
    expect(u.queryByText("Yeni Hastalık")).toBeNull(); // ötekiler kapalı başlar
    fireEvent.press(u.getByTestId("hastalik-diger-olasiliklar"));
    expect(u.queryByText(/%\d/)).toBeNull();
    expect(u.queryByText(new RegExp(T("ai.hastalik.sonuc.yuzdeNotu").slice(0, 20)))).toBeNull();
    for (const k of ["olasi", "dusuk"]) expect(u.queryByText(T(`ai.hastalik.olasilik.${k}`))).not.toBeNull();
    expect(u.queryByText("Mide ve bağırsak iltihabı")).not.toBeNull();
    expect(u.queryByText("Kedi gençlik hastalığı: ağır kusma ve ishal")).not.toBeNull();
    expect(u.queryByText("Yeni Hastalık")).not.toBeNull();
  });
  it("KRİTİK: ev sahibinde iki uzman terimi günlük dilde; seçilen belirtinin sırası değişmez", async () => {
    const u = await ekran();
    openSection(u, "belirti");
    expect(u.queryByText(T("ai.hastalik.semptom.dehidrasyon"))).toBeNull();
    expect(u.queryByText(T("ai.hastalik.semptom.deriLezyonlari"))).toBeNull();
    await bas(u, T("ai.hastalik.semptom.sahip.deriLezyonlari"));
    await bas(u, T("ai.hastalik.semptom.sahip.dehidrasyon"));
    await bas(u, T("ai.hastalik.teshisiBaslat"));
    expect(mockPost.mock.calls.find((c) => c[0] === "/ai/disease")?.[1].symptom_indices).toEqual([7, 13]);
  });
  it("KRİTİK SIRA: sonuç varken geçersiz ateş yazıp değerlendirince eski sonuç kalkar; düzeltince yenisi gelir", async () => {
    const u = await belirti();
    expect(u.queryByTestId("ai-sonuc") === null).toBe(false); // ön koşul: sonuç ekranda
    fireEvent.press(u.getByTestId("hastalik-olcum-ekle")); // ev sahibinde nabız ve ateş kapalı başlar
    const ates = () => u.getByLabelText(T("ai.hastalik.form.atesEtiketi"));
    fireEvent.changeText(ates(), "100");
    await bas(u, T("ai.hastalik.teshisiBaslat"));
    expect(u.queryByTestId("ai-sonuc") === null).toBe(true);
    fireEvent.changeText(ates(), "39");
    await bas(u, T("ai.hastalik.teshisiBaslat"));
    expect(u.queryByText("Mide ve bağırsak iltihabı")).not.toBeNull();
  });
  it.each(["pet_owner", "veterinarian"] as const)("BG43 (%s): formun ipucu yaş ve kilonun nereden geldiğini okuyanın sözüyle söyler", async (mode) => {
    mockMode = mode;
    const u = await ekran();
    if (mode === "veterinarian") fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    else openSection(u, "belirti");
    const [own, clinic] = [T("ai.hastalik.ipucuKayitSahip"), T("ai.hastalik.ipucuKayit")];
    expect([own, clinic]).toEqual(["Yaş ve kilo hayvanınızın kaydından gelir", "Yaş ve kilo hasta kaydından gelir"]);
    expect([own, clinic].map((x) => u.queryAllByText(x).length)).toEqual(mode === "pet_owner" ? [1, 0] : [0, 1]);
  });
  it("KARŞIT: hekimde yüzde, yüzde notu ve uzman terimleri AYNEN; açıklama satırı yok", async () => {
    mockMode = "veterinarian";
    const u = await belirti();
    expect(rowLabels(u, "hastalik-olasiliklar")).toEqual(["Gastroenterit %100", expect.stringMatching(/ %75$/), "Yeni Hastalık %10"]);
    expect(u.queryByText(new RegExp(T("ai.hastalik.sonuc.yuzdeNotu").slice(0, 20)))).not.toBeNull();
    expect(u.queryByText(T("ai.hastalik.semptom.dehidrasyon"))).not.toBeNull();
    expect(u.queryByText("Mide ve bağırsak iltihabı")).toBeNull();
  });
});

describe("DA-17 (PUI-5) — kayıt gecikti iletisi", () => {
  const gecIleti = async () => {
    mockPost.mockResolvedValue({ status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }] });
    const u = await ekran();
    if (mockMode === "veterinarian") fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    else openSection(u, "belirti");
    for (const k of ["semptom.kusma", "semptom.ishal", "teshisiBaslat"]) await bas(u, T(`ai.hastalik.${k}`));
    return mockPost.mock.calls.find((c) => c[0] === "/ai/log")?.[3].zamanAsimiMesaji;
  };
  it("KRİTİK: ev sahibine olmayan sekme adı söylenmez; hekimde AYNEN", async () => {
    const sahip = await gecIleti();
    expect(sahip).toBe(T("ai.hata.kayitSuruyorSahip"));
    expect(sahip).not.toMatch(/sekme|araştırma|›/);
    mockMode = "veterinarian"; mockHastaNo += 1; mockPost.mockClear();
    expect(await gecIleti()).toBe(T("ai.hata.kayitSuruyor"));
  });
});

describe("hastalikAciklamasi — sözleşme", () => {
  const ADLAR = Object.keys((require("@/i18n/tr/ai.json") as any).hastalik.aciklama);
  const SUNUCU = ["Conjunctivitis", "Feline Asthma", "Feline Calicivirus", "Feline Chlamydiosis", "Feline Herpesvirus", "Feline Immunodeficiency Virus",
    "Feline Infectious Peritonitis", "Feline Leukemia Virus", "Feline Panleukopenia", "Feline Renal Disease", "Fungal Infection", "Gastroenteritis",
    "Hyperthyroidism", "Inflammatory Bowel Disease", "Intestinal Parasites", "Pancreatitis", "Ringworm", "Upper Respiratory Infection"];
  it("KRİTİK: modelin 18 hastalığının HER birinin ayrı açıklaması var (TR + EN); katalogda sahipsiz açıklama yok", async () => {
    for (const dil of ["tr", "en"]) {
      await act(async () => { await i18n.changeLanguage(dil); });
      const metinler = SUNUCU.map(hastalikAciklamasi);
      expect(metinler.filter((m) => !m || m.startsWith("ai."))).toEqual([]);
      expect(new Set(metinler).size).toBe(ADLAR.length);
    }
  });
  it("bilinmeyen ad → boş; yazım farkı (alt çizgi, tire, boşluk) aynı", () => {
    expect(hastalikAciklamasi("Bilinmeyen")).toBe("");
    expect(hastalikAciklamasi(" feline_asthma ")).toBe(hastalikAciklamasi("Feline-Asthma"));
  });
});
