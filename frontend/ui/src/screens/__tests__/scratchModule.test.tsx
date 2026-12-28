// Author: mertaygn, cglrgrkn
/**
 * YARA KAPANMA (SCRATCH) MODÜLÜ — davranış kilitleri (plan: scratch-entegrasyon-plani.md v3 §5-6).
 *
 * Kilitlenen davranışlar:
 *  1) Profil: modül YALNIZ researcher'da görünür (karar 0.2 — fiili gizleme UI'da,
 *     backend kapısı uykuda olduğu için bu satır tek gerçek gizleme katmanıdır).
 *  2) Tek girdi → çoklu görsel: butonlu galeri; buton geçişi sahnedeki görseli değiştirir;
 *     [XAI]/[3'lü] butonları YALNIZ yanıtta alan varsa (zarif düşüş — eski backend'de buton yok).
 *  3) n_cells==0 uyarısı: dejenere sekmeler yok, uyarı metni + [Orijinal] var.
 *  4) Karşılaştır (karar 0.8): iki analizden Δ kapanma kartı.
 */
let mockMode = "researcher";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
// Her test FARKLI hasta id'si alır → ekranın KENDİ resetAiCachesForOwner mekanizması
// modül-seviyesi cache'leri temizler (moduleCache testler arası sızıyordu — ölçüldü;
// resetModules çözümü React kopyasını da tazeleyip render'ı kırıyor, KULLANMA).
let mockHastaId = 1;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `Deney-${mockHastaId}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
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
// Dosya seçici: TIF dosyası (native foto seçici TIFF listelemez → DocumentPicker deseni)
let mockDosyaAdi = "CONTROL-0H.tif";
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: `file:///${mockDosyaAdi}`, name: mockDosyaAdi, file: null }],
  })),
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { rowLabels } from "./aiHubNavigation";
import { apiPost } from "@/services/apiClient";
import i18n from "i18next";

const TAM_YANIT = {
  status: "success", n_cells: 2085, coverage_ratio: 0.47, score_mean: 0.61,
  scratch_yonu: "dikey", pixel_mm: 0.0016, device: "cuda:0",
  closure: { closure_pct: 29.3, mean_gap_um: 428, max_gap_um: 1278.4, gap_area_mm2: 1.0422 },
  input_image_base64: "GIRDI64", seg_image_base64: "SEG64",
  overlay_image_base64: "OV64", analysis_image_base64: "AN64", closure_image_base64: "CL64",
};

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

async function moduluAcVeSec(u: ReturnType<typeof render>) {
  fireEvent.press(u.getAllByLabelText("Yara Kapanma (Scratch)")[0]);
  fireEvent.press(u.getByText(/Görüntü seç/));
  await waitFor(() => u.getByText(mockDosyaAdi));
}

beforeEach(() => {
  mockDosyaAdi = "CONTROL-0H.tif";
  mockHastaId += 1;              // sahip değişimi → ekran cache'leri kendisi temizler
  mockMode = "researcher";
  global.fetch = jest.fn();
});

describe("Yara Kapanma (Scratch) modülü", () => {
  it("KRITIK: yalnız researcher profili görür (karar 0.2 — tek gizleme katmanı UI)", () => {
    const u = render(<Ekran />);
    expect(u.getAllByLabelText("Yara Kapanma (Scratch)").length).toBeGreaterThan(0);
    u.unmount();
    mockMode = "veterinarian";
    const v = render(<Ekran />);
    expect(v.queryAllByLabelText("Yara Kapanma (Scratch)")).toHaveLength(0);
  });

  it("KRITIK: tek girdi → metrikler + butonlu galeri; buton sahne görselini değiştirir; XAI butonu alan yokken GİZLİ", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti(TAM_YANIT);
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });

    await waitFor(() => u.getByText("Kapanma %29,3"));
    expect(rowLabels(u, "scratch-olculer")).toEqual([
      "Hücre sayısı · 2085", "Boşluk alanı · 1,0422 mm²", "Kaplama oranı · 0,47", "Ort. boşluk · 428 µm", "En geniş boşluk · 1278,4 µm", "Skor · 0,61",
    ]);
    // varsayılan sekme: Kapanma (primary endpoint)
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("CL64");
    // butonla geçiş: Analiz → AN64, Orijinal → GIRDI64 (TIF'in tek gösterim yolu)
    fireEvent.press(u.getByText("Analiz"));
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("AN64");
    fireEvent.press(u.getByText("Orijinal"));
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("GIRDI64");
    // XAI alanları yanıtta YOK → butonları da YOK (zarif düşüş: boş sekme basılmaz)
    expect(u.queryByText("XAI")).toBeNull();
    expect(u.queryByText("3'lü panel")).toBeNull();
  });

  it("KRITIK: XAI'li yanıtta [XAI]/[3'lü] butonları belirir; xai_error'da yalnız satır", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti({ ...TAM_YANIT, xai_image_base64: "XAI64", xai_side_by_side_base64: "P364" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText("XAI"));
    fireEvent.press(u.getByText("3'lü panel"));
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("P364");

    // xai_error: buton yok, satır var. ⚠️ Button 400ms çift-tık korumalı (ölçüldü:
    // peş peşe programatik basiş yutuluyordu) → ikinci basiştan önce bekle.
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fetchYaniti({ ...TAM_YANIT, xai_error: "Açıklama üretilemedi" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText(/Açıklama üretilemedi/));
    expect(u.queryByText("3'lü panel")).toBeNull();
  });

  it("KRITIK (B4): anahtar AÇIK → sahne doğrudan [XAI] ile açılır; istenip gelmeyince uyarı; uyari yolunda uyarı YOK", async () => {
    // Bug: ısı haritası istenip üretilmişken sonuç hep "Kapanma"ya iniyor, [XAI] chip'i iki tık
    // arkada sessiz kalıyordu → operatör "ısı haritası gelmedi" sanıyordu. Ayrıca eski backend
    // (alan da xai_error da yok) tamamen sessizdi. `uyari` (hücre yok) yolunda XAI TASARIM GEREĞİ
    // üretilmez → orada uyarı YANLIŞ olur (doğrulayıcı mutasyonla kanıtladı: `!result.uyari` şart).
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fireEvent.press(u.getByText(/Isı haritası üret/));
    fetchYaniti({ ...TAM_YANIT, xai_image_base64: "XAI64", xai_side_by_side_base64: "P364" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText("XAI"));
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("XAI64"); // sahne XAI ile AÇILDI
    fireEvent.press(u.getByText("Kapanma")); // sekme
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("CL64");
    // Eski backend: XAI alanı da xai_error da yok → istenip gelmedi uyarısı
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fetchYaniti({ ...TAM_YANIT });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText(/bu yanıtta gelmedi/));
    // Hücre-yok `uyari` yolu: XAI üretilmez (tasarım) → "gelmedi" uyarısı OLMAMALI
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fetchYaniti({ status: "success", n_cells: 0, closure: null, uyari: "Hucre tespit edilemedi",
      input_image_base64: "GIRDI64", scratch_yonu: "dikey", pixel_mm: 0.0016, device: "cpu" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText(/Hucre tespit edilemedi/));
    expect(u.queryByText(/bu yanıtta gelmedi/)).toBeNull();
  });

  it("KRITIK: hücre-yok uyarısı — dejenere sekme YOK, uyarı + Orijinal VAR", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti({ status: "success", n_cells: 0, closure: null,
      uyari: "Hucre tespit edilemedi — goruntuyu ve objektif secimini kontrol edin.",
      input_image_base64: "GIRDI64", scratch_yonu: "dikey", pixel_mm: 0.0016, device: "cpu" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText(/kontrol edin/));
    expect(u.queryByText("Kapanma")).toBeNull();
    expect(u.queryByText("Segmentasyon")).toBeNull();
    expect(u.getByText("Orijinal")).toBeTruthy();
    expect(u.getByTestId("sc-stage").props.source.uri).toContain("GIRDI64");
  });

  it("KRITIK: Karşılaştır — iki analizden Δ kapanma (karar 0.8, çalışmanın asıl sorusu)", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti({ ...TAM_YANIT, closure: { ...TAM_YANIT.closure, closure_pct: 4.3, mean_gap_um: 1053 } });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText("Kapanma %4,3"));
    // Aynı-etiket yeniden-analizi kaydı GÜNCELLER (ölçüldü: kendisiyle Δ sahtesi) →
    // karşılaştırma FARKLI dosyayla yapılır.
    mockDosyaAdi = "CONTROL-24H.tif";
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fireEvent.press(u.getByText("Görüntü seç"));
    await waitFor(() => u.getByText("CONTROL-24H.tif"));
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); }); // 400ms çift-tık koruması
    fetchYaniti(TAM_YANIT);
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText("Kapanma %29,3"));

    expect(u.queryByTestId("scratch-fark") === null).toBe(true); // istenince açılır
    fireEvent.press(u.getByText(/^Karşılaştır/));
    await waitFor(() => u.getByText("Δ +25,0 puan"));
    expect(u.getByText("CONTROL-0H %4,3 → CONTROL-24H %29,3 · ort. boşluk 1053→428 µm")).toBeTruthy();
  });
});

/**
 * 5) GİRDİ ÖNİZLEMESİ (2026-09-09 sahip isteği: "girdi fotosu görünmüyor, sadece ismi yazıyor").
 *
 * ⚠️ TIF GERÇEĞİ KORUNUR: tarayıcı/RN Image TIFF render EDEMEZ (plan v2 §2/11 ölçümü) ve bu modül
 * shrinkForUpload'ı BİLİNÇLİ atlar (küçültme µm/mm² ölçümünü bozar). Bu yüzden önizleme:
 *   · png/jpg → yerel URI ile ANINDA,
 *   · tif → analizden SONRA sunucunun ürettiği JPEG (`input_image_base64`) ile.
 * Kapı ikisini de ölçer; ayrıca önizlemenin yüklenen veriye dokunmadığını (ham dosya gider)
 * mevcut sözleşme testleri koruyor.
 */
describe("Yara Kapanma — girdi önizlemesi", () => {
  it("KRITIK: png/jpg seçilince önizleme ANINDA görünür (yalnız dosya adı değil)", async () => {
    mockDosyaAdi = "yara-0h.png";
    const u = render(<Ekran />);
    await moduluAcVeSec(u);

    const on = await waitFor(() => u.getByLabelText(/Girdi görüntüsü önizlemesi: yara-0h\.png/));
    expect(on.props.source?.uri).toBe("file:///yara-0h.png");
    // TIF ipucu png'de GÖRÜNMEZ (yanlış yönlendirme olurdu).
    expect(u.queryByText(/TIF önizlemesi tarayıcıda gösterilemez/)).toBeNull();
  });

  it("KRITIK: TIF'te önce ipucu, analizden SONRA sunucu JPEG'i [Orijinal] sekmesinde görünür", async () => {
    mockDosyaAdi = "CONTROL-0H.tif";
    const u = render(<Ekran />);
    await moduluAcVeSec(u);

    // Analiz ÖNCESİ: önizleme yok ama SEBEBİ ve ne zaman geleceği yazılı.
    expect(u.queryByLabelText(/Girdi görüntüsü önizlemesi/)).toBeNull();
    expect(u.getByText(/TIF önizlemesi tarayıcıda gösterilemez/)).toBeTruthy();

    fetchYaniti({ ...TAM_YANIT, input_image_base64: "GIRDI64" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });

    // Sahne sonucu gösterir; girdi, sunucunun JPEG'iyle [Orijinal] sekmesindedir ve seçilen dosyanın adı yazılı kalır.
    await waitFor(() => u.getByText("Orijinal"));
    fireEvent.press(u.getByText("Orijinal"));
    expect(u.getByTestId("sc-stage").props).toMatchObject({ accessibilityLabel: "Orijinal", source: { uri: "data:image/jpeg;base64,GIRDI64" } });
    expect(u.getByText("CONTROL-0H.tif")).toBeTruthy();
    expect(u.queryByText(/TIF önizlemesi tarayıcıda gösterilemez/)).toBeNull();
  });

  it("KRITIK: ROI açıklaması 'yaraya dik' DEMEZ (çizim yarayı İÇİNE alır)", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti(TAM_YANIT);
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });

    await waitFor(() => u.getByText("Kapanma %29,3"));
    await act(async () => { fireEvent.press(u.getByText("Analiz")); });
    // 🔴 Eski metin "yaraya dik ROI kuşağı" idi ve çizim de öyle yapılıyordu (arıza).
    expect(u.queryByText(/yaraya dik/)).toBeNull();
    expect(u.getByText(/yarayı içine alan ilgi bölgesi kuşağı/)).toBeTruthy(); // UX-047: ROI → ilgi bölgesi
  });

  // UX-069 (B6, istem 136B G5b-4a): hücre tespit edilemediyse (`uyari`) kayıt Geçmiş'e YAZILMAZ (eskiden "Hücre tespit edilemedi" kaydı);
  // KARŞIT: başarılı kapanma AYNEN tek kayıt.
  it("KRITIK UX-069: hücre-yok `uyari` sonucu Geçmiş'e yazılmaz; başarılı sonuç tek kayıt", async () => {
    const kayitlar = () => (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/log");
    (apiPost as jest.Mock).mockClear();
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti({ status: "success", n_cells: 0, closure: null, uyari: "Hucre tespit edilemedi",
      input_image_base64: "GIRDI64", scratch_yonu: "dikey", pixel_mm: 0.0016, device: "cpu" });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText(/Hucre tespit edilemedi/));
    expect(kayitlar()).toHaveLength(0);
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fetchYaniti({ ...TAM_YANIT });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(kayitlar()).toHaveLength(1));
    expect(String(kayitlar()[0][1].summary)).toMatch(/^Kapanma %/);
  });

  // INC-D-20 arayüz kolu (Y597 / K-d13): yara modeli modül AÇILINCA ısınır (`POST /ai/vision/scratch/isit`, JSON gövde); sunucu
  // "hazirlaniyor" derse İLK analizde 8 sn beklemeden "Model hazırlanıyor…" görünür; model yanıt verince ipucu kalkar.
  describe("INC-D-20 — modül açılınca model ısıtma", () => {
    const ipucu = () => i18n.t("ai.scratch.modelHazirlaniyor");
    const isitCagrilari = () => (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/vision/scratch/isit");
    // uçuştaki analiz istekleri test SONUNDA (başarısız olsa da) çözülür — 300 sn'lik zaman aşımı zamanlayıcısı jest'i bekletmesin
    let acikIstekler: ((v: unknown) => void)[] = [];
    const bekleyenFetch = () => new Promise((r) => { acikIstekler.push(r); });
    afterEach(async () => {
      await act(async () => { acikIstekler.forEach((c) => c({ ok: true, json: async () => ({ ...TAM_YANIT }) })); });
      acikIstekler = [];
      (apiPost as jest.Mock).mockImplementation(async () => null);
    });

    it("KRİTİK: modül açılınca ısıtma ucu JSON gövdeyle BİR KEZ çağrılır", async () => {
      (apiPost as jest.Mock).mockClear();
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      expect(isitCagrilari()).toHaveLength(1);
      expect(isitCagrilari()[0][1]).toEqual({});
    });

    it("KRİTİK: sunucu 'hazirlaniyor' → ilk analiz sürerken ipucu HEMEN (8 sn beklemeden); yanıttan sonra ikinci analizde ipucu YOK", async () => {
      (apiPost as jest.Mock).mockImplementation(async (yol: string) => (yol === "/ai/vision/scratch/isit" ? { status: "success", durum: "hazirlaniyor" } : null));
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryByText(ipucu())).not.toBeNull();
      expect(u.queryByText("Birkaç dakika sürebilir · 0 sn geçti")).not.toBeNull(); // K-b22 #4: "5–30 sn" ile çelişmez
      await act(async () => { acikIstekler.shift()?.({ ok: true, json: async () => ({ ...TAM_YANIT }) }); });
      await waitFor(() => expect(u.queryByText(ipucu())).toBeNull());
      await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryByText(ipucu())).toBeNull();
    });

    it("KARŞIT: model zaten hazır → analiz sürerken (8 sn dolmadan) ipucu YOK", async () => {
      (apiPost as jest.Mock).mockImplementation(async (yol: string) => (yol === "/ai/vision/scratch/isit" ? { status: "success", durum: "hazir" } : null));
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryByText(ipucu())).toBeNull();
    });

    // INC-B-36 (VG-1 / GGV-1): durum yalnız AÇILIŞTA soruluyordu → model o arada hazır olsa da ilk analizde "Model hazırlanıyor…" yazıyordu.
    it("KRİTİK (VG-1): açılışta 'hazirlaniyor', analizden ÖNCE model hazır oldu → analizde ipucu YOK", async () => {
      let durum = "hazirlaniyor";
      (apiPost as jest.Mock).mockImplementation(async (yol: string) => (yol === "/ai/vision/scratch/isit" ? { status: "success", durum } : null));
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      durum = "hazir";
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryAllByText(i18n.t("ai.ortak.analizEdiliyor"))).toHaveLength(2); // düğme + bekleme kutusu
      expect(u.queryByText(ipucu())).toBeNull();
    });

    it("KARŞIT: ısıtma sorusu başarısız (yanıt yok) → 'hazırlanıyor' SÖYLENMEZ", async () => {
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryAllByText(i18n.t("ai.ortak.analizEdiliyor"))).toHaveLength(2); // düğme + bekleme kutusu
      expect(u.queryByText(ipucu())).toBeNull();
    });

    it("KRİTİK (GEÇ GELEN): açılış sorusunun 'hazirlaniyor' yanıtı ilk analiz BİTTİKTEN sonra, ikinci analiz sürerken gelir → ipucu YOK", async () => {
      let gecYanit: ((v: unknown) => void) | undefined;
      (apiPost as jest.Mock).mockImplementation((yol: string) => (yol === "/ai/vision/scratch/isit"
        ? new Promise((c) => { gecYanit = c; }) : Promise.resolve(null)));
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      fetchYaniti(TAM_YANIT);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      await waitFor(() => u.getByText("Kapanma %29,3"));
      await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
      (global.fetch as jest.Mock).mockImplementationOnce(bekleyenFetch);
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      expect(u.queryAllByText(i18n.t("ai.ortak.analizEdiliyor"))).toHaveLength(2); // düğme + bekleme kutusu
      expect(gecYanit).toBeDefined();
      await act(async () => { gecYanit?.({ status: "success", durum: "hazirlaniyor" }); });
      expect(u.queryByText(ipucu())).toBeNull();
    });
  });

  // K-b49 (INC-B-36): model belleğe girerken gelen analiz 429 + `X-PEMF-Neden: model_hazirlaniyor` alır; ekran bekleyip KENDİSİ yineler.
  describe("K-b49 — model hazırlanırken gelen analiz kendiliğinden yinelenir", () => {
    const HAZIRLANIYOR = "Yara-kapanma modeli hazırlanıyor — birazdan yeniden deneyin.";
    const yanit429 = (neden: string | null, detail: string) => ({
      ok: false, status: 429, headers: { get: (ad: string) => (ad === "X-PEMF-Neden" ? neden : null) }, json: async () => ({ detail }),
    });
    const ipucu = () => i18n.t("ai.scratch.modelHazirlaniyor");
    const ilerlet = async (ms: number) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };
    const basla = async () => {
      const u = render(<Ekran />);
      await moduluAcVeSec(u);
      jest.useFakeTimers();
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      await ilerlet(0);
      return u;
    };
    afterEach(() => { jest.useRealTimers(); });

    it("KRİTİK: 429 (model hazırlanıyor) → hata YOK, ipucu var; 4 sn sonra aynı girdi kendiliğinden gider ve sonuç gelir", async () => {
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce(yanit429("model_hazirlaniyor", HAZIRLANIYOR))
        .mockResolvedValueOnce(yanit429("model_hazirlaniyor", HAZIRLANIYOR))
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => TAM_YANIT });
      const u = await basla();
      expect(u.queryByText(ipucu())).not.toBeNull();
      expect(u.queryByText(HAZIRLANIYOR)).toBeNull();
      expect(global.fetch).toHaveBeenCalledTimes(1);
      await ilerlet(3_900);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      await ilerlet(200);
      expect(global.fetch).toHaveBeenCalledTimes(2);
      await ilerlet(4_000);
      expect(global.fetch).toHaveBeenCalledTimes(3);
      const istekler = (global.fetch as jest.Mock).mock.calls;
      expect(istekler[2][0]).toBe(istekler[0][0]);
      expect(istekler[2][1].body).toBe(istekler[0][1].body);
      expect(u.queryByText("Kapanma %29,3")).not.toBeNull();
      expect(u.queryByText(ipucu())).toBeNull();
    });

    it("KARŞIT: başlıksız 429 (başka analiz sürüyor) → yinelenmez, sunucunun iletisi görünür", async () => {
      (global.fetch as jest.Mock).mockResolvedValue(yanit429(null, "Yara-kapanma modeli şu anda meşgul"));
      const u = await basla();
      expect(u.queryByText(/şu anda meşgul/)).not.toBeNull();
      await ilerlet(20_000);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it("KRİTİK: model 3 dk içinde hazır olmazsa yineleme DURUR ve ileti görünür", async () => {
      (global.fetch as jest.Mock).mockImplementation(async () => yanit429("model_hazirlaniyor", HAZIRLANIYOR));
      const u = await basla();
      await ilerlet(170_000);
      expect(u.queryByText(HAZIRLANIYOR)).toBeNull();
      await ilerlet(15_000);
      expect(u.queryByText(HAZIRLANIYOR)).not.toBeNull();
      const sayi = (global.fetch as jest.Mock).mock.calls.length;
      expect(sayi).toBe(46);
      await ilerlet(60_000);
      expect(global.fetch).toHaveBeenCalledTimes(sayi);
    });

    it("KRİTİK: beklerken yön değişti → eski parametreli istek YENİDEN GÖNDERİLMEZ, düğme açılır", async () => {
      (global.fetch as jest.Mock).mockImplementation(async () => yanit429("model_hazirlaniyor", HAZIRLANIYOR));
      const u = await basla();
      await act(async () => { fireEvent.press(u.getByText(i18n.t("ai.scratch.yatay"))); });
      await ilerlet(10_000);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(u.queryByText("Değerlendir")).not.toBeNull();
      expect(u.queryByText(HAZIRLANIYOR)).toBeNull();
    });

    it("Y87: beklerken ekran kapandı → istek sürer, sonuç başlatıldığı hastaya yazılır", async () => {
      (apiPost as jest.Mock).mockClear();
      const hasta = `Deney-${mockHastaId}`;
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce(yanit429("model_hazirlaniyor", HAZIRLANIYOR))
        .mockResolvedValueOnce(yanit429("model_hazirlaniyor", HAZIRLANIYOR))
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => TAM_YANIT });
      const u = await basla();
      u.unmount();
      await ilerlet(8_100);
      expect(global.fetch).toHaveBeenCalledTimes(3);
      const kayit = (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === "/ai/log");
      expect(kayit).toHaveLength(1);
      expect(JSON.stringify(kayit[0][1])).toContain(hasta);
    });
  });
});
