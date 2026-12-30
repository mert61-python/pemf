// Author: mertaygn, cglrgrkn
/**
 * UX-043 (istem 136B G5-AI): fantom 18 tümör / petri 24 kuyu sonucunda HER satır iki satırdı ve "konum çözülemedi …" /
 * "(mm² hesaplanmadı)" her satırda tekrarlanıyordu (~1 400 px aynı cümle); "PEMF girdisi GEÇERSİZ · tespit güvenilir" aynı satırdaydı;
 * dışa aktarma yoktu. SONRA: satır başına TEK satır (tablo); hepsinde aynı olan eksik listenin üstünde BİR kez; tespit güvenilirliği
 * ayrı satır; [CSV indir] [Panoya kopyala] (CSV içeriği ölçülür). Karışık durumda (bazısının konumu var) satır başına konum AYNEN.
 */
const mockIndir = jest.fn(async (_ad: string, _m: string): Promise<SavedCsv | null> => null);
const mockKopyala = jest.fn(async (_m: string): Promise<"kopyalandi" | "paylasildi" | null> => "paylasildi");
jest.mock("@/utils/resultExport", () => {
  const gercek = jest.requireActual("@/utils/resultExport");
  return { ...gercek, csvIndir: (a: string, m: string) => mockIndir(a, m), panoyaKopyala: (m: string) => mockKopyala(m) };
});
let mockMode = "researcher";
const mockToast = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: jest.fn(() => "hata"),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 900;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `V2V3-${mockHastaId}` } }),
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
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///g.jpg", base64: "G64", file: null }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///g-kucuk.jpg", base64: "G64" })),
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { closeJobError, setToastHandler } from "@/services/toastBridge";
import type { SavedCsv } from "@/utils/resultExport";
import { rowLabels } from "./aiHubNavigation";

const tumor = (id: string | undefined, c: number[] | null, mm2: number | null, px: number | null = 1200) => ({ tumor_id: id, centroid_cabin_mm: c, area_mm2: mm2, area_px: px });
const FANTOM = (bolgeler: any[], reliable = true, gecerli = false) => ({
  status: "success", success: true, method: "coil_ring", mm_per_px: 0.31, n_tumor: bolgeler.length, tumor_regions: bolgeler,
  image_base64: "OUT64", reliable,
  pemf_kapisi: { surulebilir: gecerli, pemf_gecerli: gecerli, nedenler: gecerli ? [] : ["pemf_gecersiz"], eylem: "", mesajlar: [], varsayimlar: [] },
});
const kuyu = (id: string, label: string, c: number[] | null, reasons: string[] = []) => ({
  well_id: id, label, organ_id: label === "cancer" ? 1 : 0, centroid_cabin_mm: c, area_mm2: 150, area_px: 900, cancer_reasons: reasons,
});
const PETRI = (kuyular: any[]) => ({
  status: "success", success: true, method: "plate_grid", mm_per_px: 0.118, n_wells: kuyular.length,
  n_cancer: kuyular.filter((k) => k.label === "cancer").length, n_healthy: kuyular.filter((k) => k.label !== "cancer").length,
  wells: kuyular, image_base64: "OUT64", plausibility: { kip: "plaka" },
  pemf_kapisi: { surulebilir: false, pemf_gecerli: false, nedenler: ["pemf_gecersiz"], eylem: "", mesajlar: [], varsayimlar: [] },
});

let mockYanit: any = null;
beforeEach(() => {
  mockHastaId += 1;
  mockMode = "researcher";
  mockToast.mockClear();
  mockIndir.mockClear().mockImplementation(async (name) => ({ place: "shared", name }));
  mockKopyala.mockClear().mockResolvedValue("paylasildi");
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => mockYanit })) as any;
});

async function analiz(etiket: string, dugme: string, yanit: any, galeri = "Galeriden Seç") {
  mockYanit = yanit;
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText(etiket)[0]);
  await act(async () => { fireEvent.press(u.getAllByText(galeri)[0]); });
  await act(async () => { fireEvent.press(u.getByText(dugme)); });
  await waitFor(() => expect(u.queryByTestId("pemf-kapisi")).not.toBeNull());
  return u;
}
const say = (u: any, re: RegExp) => u.queryAllByText(re).length;

describe("UX-043 · fantom sonucu", () => {
  it("hepsinde konum yok + mm² yok → eksik BİR kez; satırlar tek satır, konum tekrarı YOK", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", null, null, 1200), tumor("T2", null, null, 800.4), tumor("T3", null, null)]));
    expect(u.getByTestId("sonuc-ortak-eksik").props.children).toBe(
      "Hiçbirinde konum çözülemedi (kabin dışı / geçersiz kesişim) · Alan: konum olmadığı için mm² hesaplanmadı — piksel alanı gösteriliyor"); // K-b22 #2
    expect(say(u, /konum çözülemedi \(kabin dışı/)).toBe(1); // yalnız ortak satırda (BİR kez)
    expect(say(u, /mm² hesaplanmadı\)/)).toBe(0);
    expect(rowLabels(u, "fantom-tumorler")).toEqual(["Tümör T1 · 1.200 px²", "Tümör T2 · 800 px²", "Tümör T3 · 1.200 px²"]);
  });

  it("karışık (birinde konum var) → ortak satır YOK, her satır kendi konumunu söyler", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", [-43.6, -15, -9.2], 316), tumor("T2", null, 490)]));
    expect(u.queryByTestId("sonuc-ortak-eksik")).toBeNull();
    expect(rowLabels(u, "fantom-tumorler")).toEqual([
      "Tümör T1 · 316,0 mm² · (-43,6 / -15,0 / -9,2) mm", "Tümör T2 · 490,0 mm² · konum çözülemedi (kabin dışı / geçersiz kesişim)",
    ]);
  });

  it("'PEMF girdisi GEÇERSİZ' ile 'Tümör tespiti: güvenilir' AYRI satırlarda", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", null, null)], true, false));
    expect(u.queryByText("PEMF girdisi geçersiz")).not.toBeNull();
    expect(u.queryByTestId("pemf-kapisi-tespit")?.props.children).toBe("Tümör tespiti: güvenilir");
  });

  it("[CSV indir] → fantom-tumorler.csv (başlık + mm / mm² / px; eksik hücre boş); [Panoya kopyala] aynı metin + ileti", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", [-43.6, -15, -9.234], 316.04), tumor("T2", null, null, 1200.6), tumor(undefined, null, null, null)]));
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    expect(mockIndir).toHaveBeenCalledTimes(1);
    const [ad, csv] = mockIndir.mock.calls[0];
    expect(ad).toBe("fantom-tumorler.csv");
    // kimliksiz 3. tümör sıra numarasıyla (3), px'i yoksa hücre boş
    expect(csv).toBe("tümör;x (mm);y (mm);z (mm);alan (mm²);alan (px²)\r\nT1;-43,6;-15;-9,23;316;1200\r\nT2;;;;;1201\r\n3;;;;;\r\n");
    expect(mockToast).not.toHaveBeenCalled();
    await act(async () => { fireEvent.press(u.getByText(/Panoya kopyala|Paylaş \/ kopyala/)); });
    expect(mockKopyala).toHaveBeenCalledWith(csv);
    expect(mockToast).not.toHaveBeenCalled(); // telefonda paylaşım sayfası kendisi söyler
  });

  it.each([
    ["Raporlar klasörü ve nasıl açılacağı", "reports", "petri-kuyular_2.csv", "Raporlar klasörüne kaydedildi: petri-kuyular_2.csv — Geçmiş › Seanslar'da «Dışa aktar» menüsündeki «Klasörü aç» ile açın."],
    ["tarayıcının İndirilenler klasörü", "downloads", "petri-kuyular.csv", "İndirilenler klasörüne indiriliyor: petri-kuyular.csv"],
  ] as const)("KRİTİK (2.4.5 #25): petri CSV'sinin nereye gittiği yazar — %s", async (_n, place, name, text) => {
    mockIndir.mockResolvedValue({ place, name });
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI([kuyu("A1", "healthy", [1, 2, 3])]));
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    expect(mockToast.mock.calls).toEqual([[text, "success"]]);
  });

  it("panoya kopyalandıysa (web) 'Panoya kopyalandı.' iletisi", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", null, null)]));
    mockKopyala.mockResolvedValue("kopyalandi");
    await act(async () => { fireEvent.press(u.getByText(/Panoya kopyala|Paylaş \/ kopyala/)); });
    expect(mockToast).toHaveBeenCalledWith("Panoya kopyalandı.", "success");
  });

  it("dışa aktarma olmazsa hata iletisi (sessiz başarı YOK)", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", null, null)]));
    mockIndir.mockResolvedValue(null);
    mockKopyala.mockResolvedValue(null);
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    await act(async () => { fireEvent.press(u.getByText(/Panoya kopyala|Paylaş \/ kopyala/)); });
    const hatalar = mockToast.mock.calls.filter((c) => c[1] === "error").map((c) => c[0]);
    expect(hatalar).toEqual(["Dışa aktarılamadı — tarayıcı / telefon izin vermedi. Yeniden deneyin.", "Dışa aktarılamadı — tarayıcı / telefon izin vermedi. Yeniden deneyin."]);
  });

  it("tümör yoksa dışa aktarma düğmesi yok", async () => {
    const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([]));
    expect(u.queryByText("CSV indir")).toBeNull();
    expect(u.queryByTestId("sonuc-ortak-eksik")).toBeNull();
  });
});

describe("K-b22 #2 · mm² yokluğunun nedeni", () => {
  it.each([
    ["konum var, ArUco yöntemi", { method: "aruco_pnp" }, "Alan: bu ölçekleme yönteminde mm² hesaplanmaz — piksel alanı gösteriliyor"],
    ["piksel kipi (ölçek yok)", { method: "pixel", mm_per_px: 1.0 }, "Alan: mm² hesaplanmadı (ölçek yok) — piksel alanı gösteriliyor"],
  ])("KRİTİK: %s", async (_ad, ek, metin) => {
    const u = await analiz("Fantom Tümör", "Değerlendir", { ...FANTOM([tumor("T1", [1, 2, 3], null, 900)]), ...ek });
    expect(u.getByTestId("sonuc-ortak-eksik").props.children).toBe(metin);
  });
});

describe("UX-043 · petri sonucu", () => {
  it("konumlu kuyular → ortak satır yok; ayrıntıdaki satır 'A1 · Sağlıklı · alan · (x, y, z) mm'; CSV sınıf + gerekçe", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI([kuyu("A1", "healthy", [19.3, 0, 0]), kuyu("B2", "cancer", [1, 2, 3], ["delta_b", "a,b"])]));
    expect(u.queryByTestId("sonuc-ortak-eksik")).toBeNull();
    fireEvent.press(u.getByTestId("petri-ayrinti"));
    expect(rowLabels(u, "petri-kuyular")).toEqual(["A1 · Sağlıklı · 150,0 mm² · (19,3 / 0,0 / 0,0) mm", "B2 · Kanser · 150,0 mm² · (1,0 / 2,0 / 3,0) mm"]);
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    const [ad, csv] = mockIndir.mock.calls[0];
    expect(ad).toBe("petri-kuyular.csv");
    expect(csv).toBe('kuyu;sınıf;x (mm);y (mm);z (mm);alan (mm²);alan (px²);gerekçe\r\nA1;Sağlıklı;19,3;0;0;150;900;\r\nB2;Kanser;1;2;3;150;900;"delta_b; a,b"\r\n');
  });

  it("kimliksiz kuyu sıra numarasıyla; gerekçesiz kanser kuyusunda mavi piksel gerekçesi satırda", async () => {
    const mavi = { ...kuyu("X", "cancer", [1, 2, 3]), well_id: undefined, n_cancer_pixels: 42 };
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI([mavi]));
    expect(rowLabels(u, "petri-kanserli")).toEqual([`1 · Kanser · ${i18n.t("ai.petri.gerekceMavi", { n: 42 })}`]);
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    expect(mockIndir.mock.calls[0][1].split("\r\n")[1]).toBe("1;Kanser;1;2;3;150;900;");
  });

  it("hiçbir kuyuda konum yok → konum eksikliği BİR kez, satırlarda yok", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI([kuyu("A1", "healthy", null), kuyu("A2", "healthy", null)]));
    expect(u.getByTestId("sonuc-ortak-eksik").props.children).toBe("Hiçbirinde konum çözülemedi (kabin dışı / geçersiz kesişim)");
    fireEvent.press(u.getByTestId("petri-ayrinti"));
    expect(rowLabels(u, "petri-kuyular")).toEqual(["A1 · Sağlıklı · 150,0 mm²", "A2 · Sağlıklı · 150,0 mm²"]);
    expect(say(u, /konum çözülemedi \(kabin dışı/)).toBe(1); // yalnız ortak satırda (BİR kez)
  });
});

/** INC-B-9 (istem 136B G5-AI3, erken inceleme B-G5AI-1): ölçeksiz kipte (method "pixel", mm_per_px 1) hat konumu PİKSEL farkı olarak
 *  döndürür (fantom / petri `_to_mm` → (dx, dy, 0)); ekran "px" yazıyordu ama CSV başlığı sabit "x (mm)…" idi → araştırmacı piksel
 *  farkını milimetre sanırdı (D1.E07: px değeri mm etiketiyle yazılmaz). Başlık kipin birimini söyler; ölçekli kipte "(mm)" AYNEN. */
describe("INC-B-9 · piksel kipinde CSV konum başlığı (px)", () => {
  it("fantom piksel kipi → 'x (px),y (px),z (px)'; ekrandaki satır da px", async () => {
    const yanit = { ...FANTOM([tumor("T1", [12.5, -3, 0], null, 400)]), method: "pixel", mm_per_px: 1.0 };
    const u = await analiz("Fantom Tümör", "Değerlendir", yanit);
    expect(u.queryByText(/\(12,5 \/ -3,0 \/ 0,0\) px/)).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    expect(mockIndir.mock.calls[0][1]).toBe("tümör;x (px);y (px);z (px);alan (mm²);alan (px²)\r\nT1;12,5;-3;0;;400\r\n");
  });

  it("petri piksel kipi → 'x (px),y (px),z (px)' (kuyu / sınıf / gerekçe sütunları aynen)", async () => {
    const yanit = { ...PETRI([kuyu("A1", "healthy", [40, 7, 0])]), method: "pixel", mm_per_px: 1.0 };
    const u = await analiz("Petri Kuyu", "Değerlendir", yanit);
    await act(async () => { fireEvent.press(u.getByText("CSV indir")); });
    expect(mockIndir.mock.calls[0][1]).toBe("kuyu;sınıf;x (px);y (px);z (px);alan (mm²);alan (px²);gerekçe\r\nA1;Sağlıklı;40;7;0;150;900;\r\n");
  });

  it("İngilizce: piksel kipinde 'x (px)', ölçekli kipte 'x (mm)'", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    try {
      const px = await analiz("Tumor Phantom", "Evaluate", { ...FANTOM([tumor("T1", [1, 2, 0], null)]), method: "pixel", mm_per_px: 1.0 }, "Choose from Gallery");
      await act(async () => { fireEvent.press(px.getByText("Download CSV")); });
      expect(mockIndir.mock.calls[0][1].split("\r\n")[0]).toBe("tumor,x (px),y (px),z (px),area (mm²),area (px²)");
      px.unmount();
      const mm = await analiz("Tumor Phantom", "Evaluate", FANTOM([tumor("T1", [1, 2, 3], 10)]), "Choose from Gallery");
      await act(async () => { fireEvent.press(mm.getByText("Download CSV")); });
      expect(mockIndir.mock.calls[1][1].split("\r\n")[0]).toBe("tumor,x (mm),y (mm),z (mm),area (mm²),area (px²)");
    } finally {
      await act(async () => { await i18n.changeLanguage("tr"); });
    }
  });
});

it("GK6 YENİ-8 KRİTİK: CSV / kopyalama yeniden denenince yalnız o işin eski hatası kapanır", async () => {
  const closed: string[] = [];
  ["csv:fantom-tumorler.csv", "copy:fantom-tumorler.csv"].forEach(closeJobError); // önceki testlerin hatası
  const u = await analiz("Fantom Tümör", "Değerlendir", FANTOM([tumor("T1", null, null)]));
  setToastHandler(mockToast, (m) => { closed.push(m); });
  const now = jest.spyOn(Date, "now");
  let clock = 2_000_000_000_000;
  const press = (label: string) => {
    now.mockReturnValue((clock += 1000)); // düğme aynı eylemi 400 ms içinde ikinci kez çalıştırmaz
    return act(async () => { fireEvent.press(u.getByText(label)); });
  };
  const failed = i18n.t("ai.disaAktar.olmadi");
  mockIndir.mockResolvedValueOnce(null);
  await press("CSV indir");
  mockKopyala.mockResolvedValueOnce(null);
  await press(i18n.t("ai.disaAktar.paylas"));
  expect([mockToast.mock.calls.filter((c) => c[0] === failed).length, closed]).toEqual([2, []]);
  await press("CSV indir");
  expect(closed).toEqual([failed]);
  await press(i18n.t("ai.disaAktar.paylas"));
  setToastHandler(null);
  now.mockRestore();
  expect(closed).toEqual([failed, failed]);
});
