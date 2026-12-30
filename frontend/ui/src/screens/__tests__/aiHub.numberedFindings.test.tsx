// Author: mertaygn, cglrgrkn
/**
 * Görüntüde numara, adı yanda (tasarım s. 53, 57, 99, 101) — dört modülde görüntüdeki numara listedekiyle AYNI bulguyu gösterir.
 *  · Numaralar yalnız yazısız sonuç sayfasının üstünde (kullanıcının kendi fotoğrafında değil).
 *  · Fantomda yalnız tümörler numaralanır; organda numara güven sırasıdır; retikülositte türler sabit sırada.
 *  · Eski sunucu `image_findings` göndermez → numara hiçbir yerde yok, sonuç yine okunur.
 * GERÇEK: AiHubScreen, ImageStage, FindingMarks / FindingList. SAHTE: ağ, galeri, bağlamlar.
 */
let mockKip: "veterinarian" | "researcher" = "veterinarian";
let mockHasta = 0;
let mockYanit: object = {};
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: () => undefined }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: true }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: () => undefined, setAiProModeli: () => undefined, selectedPatient: { id: `nf-${mockHasta}`, name: `Boncuk-${mockHasta}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionFresh: false, aiVisionData: null }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: unknown }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///girdi.jpg", base64: "R0lS", file: null }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "R0lS" })) }));

import { act, fireEvent, render, waitFor, within, type RenderAPI } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { actionButton, rowLabels } from "./aiHubNavigation";

type Node = ReturnType<RenderAPI["getByTestId"]>;

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

beforeEach(() => {
  mockHasta += 1;
  global.fetch = jest.fn(async (url: unknown) => {
    const veri = String(url).includes("/ai/vision/") ? mockYanit : { status: "success", data: [] };
    return { ok: true, status: 200, json: async () => veri, text: async () => JSON.stringify(veri), headers: { get: () => "application/json" } };
  }) as unknown as typeof fetch;
});

type Bulgu = { no: number; class_key: string; confidence: number | null; box: number[] | null; center: number[] };
const bulgu = (no: number, class_key: string, box: number[] | null = [no * 10, 10, no * 10 + 8, 20]): Bulgu =>
  ({ no, class_key, confidence: 0.9, box, center: [no * 10 + 4, 15] });
const bulgular = (...items: Bulgu[]) => ({ image_findings: { image_base64: "TlVN", image_w: 100, image_h: 50, items } });

/** Modülü aç, fotoğraf seç, değerlendir, sahneyi ölç. */
async function degerlendir(kip: typeof mockKip, modul: string, sahne: string, yanit: object): Promise<RenderAPI> {
  mockKip = kip;
  mockYanit = yanit;
  const u = render(<AiHubScreen />);
  await act(async () => { fireEvent.press(u.getAllByLabelText(T(modul))[0]); });
  await act(async () => { fireEvent.press(actionButton(u, "Galeriden Seç")); });
  await act(async () => { fireEvent.press(actionButton(u, "Değerlendir")); });
  await waitFor(() => expect(u.queryByTestId("ai-sonuc")).not.toBeNull());
  fireEvent(u.getByTestId(sahne), "layout", { nativeEvent: { layout: { width: 900, height: 400 } } });
  return u;
}

/** Görüntünün üstündeki numaralar (çizim sırasıyla); numara katmanı yoksa null. */
const numaralar = (u: RenderAPI): string[] | null => {
  const katman = u.queryByTestId("numarali-bulgular");
  return katman && within(katman).queryAllByText(/./).map((n) => String(n.props.children));
};
/** Tam ekranı aç (ölçüsünü test verir) ve orada çizilen numaralar; katman yoksa null. */
async function tamEkrandakiler(u: RenderAPI, sahne: string, genislik = 1600, yukseklik = 900): Promise<string[] | null> {
  await act(async () => { fireEvent.press(u.getByTestId(`${sahne}-tam-ekran`)); });
  act(() => { u.getByTestId(`${sahne}-tam-alan`).props.onLayout({ nativeEvent: { layout: { width: genislik, height: yukseklik } } }); });
  const katman = within(u.getByTestId(`${sahne}-tam-ekran-kap`)).queryByTestId("numarali-bulgular");
  return katman && within(katman).queryAllByText(/./).map((n) => String(n.props.children));
}
/** Görüntünün üstüne ekranın çizdiği çerçeve sayısı. */
const cerceveler = (u: RenderAPI): number =>
  u.getByTestId("numarali-bulgular").findAll((n: Node) => typeof n.type === "string" && (StyleSheet.flatten(n.props.style) as { borderWidth?: number } | undefined)?.borderWidth === 2).length;

const FANTOM = {
  status: "success", success: true, method: "coil_ring", mm_per_px: 0.3, n_tumor: 2, n_healthy: 1, pemf_valid: true, reliable: true, image_base64: "RVNLSQ==",
  tumor_regions: [
    { tumor_id: "T1", centroid_cabin_mm: [-43.6, -15, -9.2], area_mm2: 316 },
    { tumor_id: "T2", centroid_cabin_mm: [-43.6, -16.5, 15.3], area_mm2: 490 },
  ],
};
const CT = {
  status: "success", image_base64: "RVNLSQ==", class_counts: { "Kidney Stone": 1, Kidney: 1 },
  detections: [{ class_name: "Kidney", conf: 0.91, bbox_xyxy: [0, 0, 20, 20] }, { class_name: "Kidney Stone", conf: 0.8, bbox_xyxy: [40, 0, 60, 20] }],
};
const ORGAN = {
  status: "success", n_organs: 4, pose_type: "epnp", pnp_residual_px: 1.2, image_base64: "RVNLSQ==",
  // İki organın güveni gelmedi: sırasını koruyup listede en sona iner.
  organs: [{ name: "mide" }, { name: "kalp", reliability: 0.7 }, { name: "akciger_sag", reliability: 0.95 }, { name: "mesane" }],
};
const HUCRE = { status: "success", image_base64: "RVNLSQ==", counts: { erythrocyte: 2, "punctate reticulocyte": 1, "aggregate reticulocyte": 0 } };

it("fantom: yalnız tümörler numaralanır; T1 / T2 listedeki tümörlerdir ve yerleri çerçevelenir", async () => {
  const u = await degerlendir("researcher", "ai.modul.fantomTumor.ad", "fantom-sahne", { ...FANTOM, ...bulgular(bulgu(1, "tumor"), bulgu(2, "healthy"), bulgu(3, "tumor")) });
  expect(numaralar(u)).toEqual(["T1", "T2"]);
  expect(cerceveler(u)).toBe(2);
  const liste = rowLabels(u, "fantom-tumorler");
  expect(liste.map((ad) => ad.split(" · ")[0])).toEqual(["T1", "T2"].map((id) => T("ai.fantom.tumorBaslik", { id })));
});

it("böbrek BT: görüntüdeki sıra tespit listesinin sırasıdır; bulunmayan sınıfın satırı numarasızdır", async () => {
  const u = await degerlendir("researcher", "ai.modul.bobrekCt.ad", "kidneyct-sahne", { ...CT, ...bulgular(bulgu(1, "Kidney"), bulgu(2, "Kidney Stone")) });
  expect(numaralar(u)).toEqual(["1", "2"]);
  expect(rowLabels(u, "ct-tespitler").map((ad) => /^\d+ · /.exec(ad)?.[0] ?? "")).toEqual(["1 · ", "2 · ", ""]);
});

it("retikülosit: türler listedeki sırayla numaralanır; hücresi olmayan türün numarası yoktur", async () => {
  const u = await degerlendir("veterinarian", "ai.modul.retikulosit.ad", "vision-sahne",
    { ...HUCRE, ...bulgular(bulgu(1, "punctate reticulocyte"), bulgu(2, "erythrocyte"), bulgu(3, "erythrocyte")) });
  expect([...numaralar(u)!].sort()).toEqual(["1", "2", "3"]);
  expect(cerceveler(u)).toBe(0); // çerçeveler görüntüye çizilmiş gelir
  const satir = (ad: string, no: string, sayi: number) => u.queryByLabelText([no, T(ad), String(sayi)].filter(Boolean).join(" · ")) !== null;
  expect(satir("ai.retikulosit.eritrosit", "1, 2", 2)).toBe(true);
  expect(satir("ai.retikulosit.noktali", "3", 1)).toBe(true);
  expect(satir("ai.retikulosit.agrege", "", 0)).toBe(true);
});

it("organ: numara güven sırasıdır (listeyle aynı); listede olmayan bulgu numaralanmaz; güveni bilinmeyen organ sona iner", async () => {
  const u = await degerlendir("veterinarian", "ai.modul.kediOrgan.ad", "catorgan-sahne",
    { ...ORGAN, ...bulgular(bulgu(1, "kalp"), bulgu(2, "akciger_sag"), bulgu(3, "dalak"), bulgu(4, "mide", null)) });
  expect(numaralar(u)).toEqual(["2", "1", "3"]);
  const cubuklar = within(u.getByTestId("organ-guvenleri"));
  expect(["1", "2", "3", "4"].map((no) => cubuklar.queryAllByText(no).length)).toEqual([1, 1, 1, 1]);
  await act(async () => { fireEvent.press(u.getByTestId("ai-organ-ayrinti")); });
  expect(rowLabels(u, "organ-konumlari").map((ad) => ad.split(" · ").slice(0, 2))).toEqual(
    [["1", "akciger_sag"], ["2", "kalp"], ["3", "mide"], ["4", "mesane"]].map(([no, organ]) => [no, T(`ai.organ.ad.${organ}`)]));
});

it("numaralar yalnız sonuç sayfasında: kullanıcının kendi fotoğrafına çizilmez", async () => {
  const u = await degerlendir("researcher", "ai.modul.bobrekCt.ad", "kidneyct-sahne", { ...CT, ...bulgular(bulgu(1, "Kidney"), bulgu(2, "Kidney Stone")) });
  expect(numaralar(u)).toHaveLength(2);
  await act(async () => { fireEvent.press(u.getByTestId("kidneyct-sahne-cip-01_input")); });
  expect(numaralar(u)).toBeNull();
});

it("tam ekranda da aynı numaralar; kullanıcının kendi fotoğrafında tam ekranda da yok (2.4.5 İNC d)", async () => {
  const u = await degerlendir("researcher", "ai.modul.bobrekCt.ad", "kidneyct-sahne", { ...CT, ...bulgular(bulgu(1, "Kidney"), bulgu(2, "Kidney Stone")) });
  expect(await tamEkrandakiler(u, "kidneyct-sahne")).toEqual(["1", "2"]);
  await act(async () => { fireEvent.press(u.getByTestId("kidneyct-sahne-tam-ekran-kapat")); });
  await act(async () => { fireEvent.press(u.getByTestId("kidneyct-sahne-cip-01_input")); });
  expect(await tamEkrandakiler(u, "kidneyct-sahne")).toBeNull();
});

describe("petri: kuyu adları plakanın kendi fotoğrafının üstünde", () => {
  const kuyu = (well_id: string, label: string, x: number, y: number, ek: object = {}) =>
    ({ well_id, label, centroid_cabin_mm: [1, 2, 3], area_mm2: 150, centroid_px: [x, y], bbox_px: [x - 10, y - 10, 20, 20], ...ek });
  const PETRI = {
    status: "success", success: true, method: "plate_grid", mm_per_px: 0.1, n_wells: 3, n_cancer: 1, n_healthy: 2, resize: { from: [400, 200], to: [200, 100], max: 200 },
    wells: [kuyu("A1", "healthy", 30, 30), kuyu("A2", "cancer", 100, 30), kuyu("A3", "healthy", 170, 30)],
    paneller: [{ k: "01_input", image_base64: "R0lS", image_w: 200, image_h: 140 }, { k: "06_predictions", ad: "Tahminler", image_base64: "UEFO", image_w: 200, image_h: 140 }],
  };
  const petri = (yanit: object) => degerlendir("researcher", "ai.modul.petriKuyu.ad", "petri-sahne", yanit);

  it("açılışta o sayfa: her kuyunun adı listedekiyle aynı, yalnız kanserli kuyu çerçeveli; not çerçeveyi anlatır", async () => {
    const u = await petri(PETRI);
    expect(numaralar(u)).toEqual(["A1", "A2", "A3"]);
    expect(cerceveler(u)).toBe(1);
    expect(u.queryAllByText(T("ai.petri.cerceveNotu"))).toHaveLength(1);
    await act(async () => { fireEvent.press(u.getByTestId("petri-sahne-cip-06_predictions")); }); // sunucunun görüntüsü sırada durur
    expect(numaralar(u)).toBeNull();
  });
  it("bütün kabini gösteren fotoğrafta plaka küçüktür: sayfa plakanın çevresini büyütür, 24 adın hepsi kendi kuyusunun üstünde (2.4.5 #26)", async () => {
    const harf = "ABCD";
    const wells = Array.from({ length: 24 }, (_, i) => kuyu(`${harf[Math.floor(i / 6)]}${(i % 6) + 1}`, "healthy", 520 + (i % 6) * 43, 450 + Math.floor(i / 6) * 40, { bbox_px: [508 + (i % 6) * 43, 440 + Math.floor(i / 6) * 40, 25, 20] }));
    const u = await petri({ ...PETRI, n_cancer: 0, resize: { from: [3000, 4000], to: [1125, 1500], max: 1500 }, wells });
    expect(numaralar(u)).toEqual(wells.map((w) => w.well_id));
    const kutu = StyleSheet.flatten(u.getByTestId("petri-sahne-kutu").props.style);
    const foto = StyleSheet.flatten(u.getByTestId("numarali-bulgular-foto").props.style) as { left: number; width: number };
    const oran = foto.width / 1125;
    expect(oran * 1125).toBeGreaterThan(kutu.width * 3); // plaka kutuyu dolduracak kadar yakın
    expect(foto.left + 508 * oran).toBeGreaterThan(0); // ilk ve son sütun kutunun içinde
    expect(foto.left + (508 + 5 * 43 + 25) * oran).toBeLessThan(kutu.width);
    // Tam ekran: aynı yakın görüntü ekranın boyunda, 24 adın hepsi üstünde; «1:1» bu sayfada doğru olmaz → %100 / %200.
    expect(await tamEkrandakiler(u, "petri-sahne")).toEqual(wells.map((w) => w.well_id));
    const tam = within(u.getByTestId("petri-sahne-tam-ekran-kap"));
    const taban = StyleSheet.flatten(tam.getByTestId("petri-sahne-gorsel-tam").props.style) as { width: number; height: number };
    expect(taban.height).toBe(900);
    expect((StyleSheet.flatten(tam.getByTestId("numarali-bulgular-foto").props.style) as { width: number }).width / taban.width).toBeCloseTo(foto.width / (kutu.width as number - 2), 3);
    const etiket = () => u.getByTestId("petri-sahne-zoom-etiket").props.children;
    fireEvent.press(u.getByTestId("petri-sahne-yakinlastir"));
    expect(etiket()).toBe("%200");
    fireEvent.press(u.getByTestId("petri-sahne-yakinlastir"));
    expect(etiket()).toBe("%200");
  });
  it("kutusu gelmeyen kanserli kuyu çerçevesiz ama vurgulu adıyla durur; yeri gelmeyen kuyu çizilmez; kanser yoksa not yalnız adları anlatır", async () => {
    const u = await petri({ ...PETRI, wells: [kuyu("A1", "healthy", 30, 30, { centroid_px: undefined }), kuyu("A2", "cancer", 100, 30, { bbox_px: undefined })] });
    expect(numaralar(u)).toEqual(["A2"]);
    expect(cerceveler(u)).toBe(0);
    const saglam = await petri({ ...PETRI, n_cancer: 0, wells: [kuyu("A1", "healthy", 30, 30)] });
    expect(saglam.queryAllByText(T("ai.petri.cerceveNotu"))).toHaveLength(0);
    expect(saglam.queryAllByText(T("ai.petri.adNotu"))).toHaveLength(1); // 2.4.5 #26: bu sayfada işaret değil ad var
    expect(saglam.queryAllByText(T("ai.petri.nokta1"))).toHaveLength(0);
  });
  it("KARŞIT: boyutu bilinmeyen fotoğrafta (telefon uygulaması) ya da kuyu yeri yoksa sayfa eklenmez, sunucunun görüntüsü açılır", async () => {
    for (const ek of [{ resize: {} }, { wells: PETRI.wells.map((w) => ({ ...w, centroid_px: undefined })) }]) {
      const u = await petri({ ...PETRI, ...ek });
      expect(numaralar(u)).toBeNull();
      expect(u.queryByTestId("petri-sahne-cip-kuyu_adlari")).toBeNull();
      expect(u.queryAllByText(T("ai.petri.nokta1"))).toHaveLength(1);
      u.unmount();
    }
  });
});

it.each([
  ["fantom", "researcher", "ai.modul.fantomTumor.ad", "fantom-sahne", FANTOM, "fantom-tumorler"],
  ["böbrek BT", "researcher", "ai.modul.bobrekCt.ad", "kidneyct-sahne", CT, "ct-tespitler"],
  ["organ", "veterinarian", "ai.modul.kediOrgan.ad", "catorgan-sahne", ORGAN, "organ-guvenleri"],
  ["retikülosit", "veterinarian", "ai.modul.retikulosit.ad", "vision-sahne", HUCRE, null],
] as const)("eski sunucu (%s): numara hiçbir yerde yok, sonuç yine listelenir", async (_ad, kip, modul, sahne, yanit, liste) => {
  const u = await degerlendir(kip, modul, sahne, yanit);
  expect(numaralar(u)).toBeNull();
  if (liste) {
    expect(rowLabels(u, liste).length).toBeGreaterThan(1);
    expect(within(u.getByTestId(liste)).queryByText("1")).toBeNull();
  } else {
    expect(u.queryByLabelText(`${T("ai.retikulosit.eritrosit")} · 2`)).not.toBeNull();
  }
});
