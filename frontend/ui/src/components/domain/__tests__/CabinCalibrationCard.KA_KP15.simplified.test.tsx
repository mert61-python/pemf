/**
 * KA KP15 (istem 112 · Y473 / Y476) — KALİBRASYON KARTI SADELEŞMESİ (işlev SİLİNMEZ — gizlenir / katlanır).
 * SÖZLEŞME: (1) temel akış hep açık — işaret durumu, yan yana [İşaretleri denetle] [Doğrula] (Doğrula elle katından çıktı; aynı uç), Doğrula
 * karesi + köşe girişleri + doğrulama sonucu; "son oynama" notu yalnız son 24 saatteyse. (2) "Örnek ayarları" katı kapalı (başlıkta özet:
 * örnek tabanı, fantom modelinde fantom kalınlığı): örnek tabanı + fantom ayarı. (3) "Gelişmiş" katı kapalı: elle kalibrasyon (Kalibre et …),
 * kalibre etmeden devam, elle kalibrasyon notları, paket dışa / içe aktar (web; KK1 web testi). Katlar açılınca HEPSİ erişilebilir ve eski eylemleri çağırır;
 * kilitliyken düğmeler pasif. testID'ler korunur. TR + EN. Sahte yalnız ağ sınırında. Beklenen metinler BURADA sabit.
 */
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { ChevronDown, ChevronRight } from "lucide-react-native";
import i18n from "i18next";
import { StyleSheet } from "react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { CabinCalibrationCard } from "@/components/domain/CabinCalibrationCard";

const KARE = {
  kareKimligi: "k1",
  genislik: 1920,
  yukseklik: 1080,
  image_base64: "QUJD",
  plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 3, metin: null },
};
const yakin = () => new Date(Date.now() - 2 * 3600 * 1000).toISOString().slice(0, 19);
const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
const HAZIR = {
  var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-03T22:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 1.5,
  kameraAdi: "FHD Camera", kameraVidPid: "VID_1BCF&PID_28C4", gorusAlani: { on: 4, arka: 2.5, sol: 0, sag: 0 }, sahneDenetimi: false,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1, boyCm: [10, 8] },
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/kalibrasyon/kare") return KARE;
    if (yol === "/ai/pro/kalibrasyon/dogrula") return { farkCm: [0.4, null, null, null], merkezFarkCm: 0.4, gecti: true, esikCm: 1 };
    if (yol === "/ai/pro/kalibrasyon/sahne-yenile") return { durum: HAZIR, kaymaPx: 3 };
    if (yol === "/ai/pro/kalibrasyon/taban") return { durum: { ...HAZIR, tabanYukseltmesiCm: 2 } };
    if (yol === "/ai/pro/kalibrasyon/fantom") return { durum: HAZIR };
    return null;
  });
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

const GIZLI = ["elle-ac", "elle", "baslat", "devam-et", "durum", "kamera", "gorus", "sahne-yok", "taban", "taban-uygula", "fantom", "fantom-kaydet"];

async function ekran(model: "petri" | "fantom" = "petri", kilitli = false) {
  const e = render(<CabinCalibrationCard model={model} kilitli={kilitli} />);
  await e.findByTestId("kabin-kalibrasyonu-isaret-durum");
  return e;
}
/** UX-094 / UX-095 (G5b-3b): kurulum / servis işleri (İşaretleri denetle, Doğrula, elle kalibrasyon, devam, paket) "Kabin servisi" penceresinde. */
const servis = (e: ReturnType<typeof render>) => fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));

it("KRİTİK KP15 + G5b-3b: kabin HAZIRKEN günlük kartta yalnız durum + Servis + Örnek ayarları — denetle / Doğrula / elle / devam / notlar GİZLİ", async () => {
  const e = await ekran("fantom");
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).toBeNull();
  for (const id of GIZLI) expect(e.queryByTestId(`kabin-kalibrasyonu-${id}`)).toBeNull();
  expect(e.getByTestId("kabin-kalibrasyonu-numune-ac")).toBeTruthy();
  expect(e.getByText("Örnek ayarları")).toBeTruthy();
  expect(e.getByTestId("kabin-kalibrasyonu-numune-ozet").props.children).toBe("Örnek tabanı +1,5 cm · Fantom 3,0 cm");
  expect(e.getByText("Servis")).toBeTruthy();
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it("KRİTİK KP15: Doğrula Serviste — kare + köşe girişleri (profil etiketi) → aynı uç → doğrulama sonucu", async () => {
  const e = await ekran();
  servis(e);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula-baslat")); });
  await e.findByTestId("kabin-kalibrasyonu-kare");
  expect(mockPost.mock.calls[0][0]).toBe("/ai/pro/kalibrasyon/kare");
  expect(e.getByTestId("kabin-kalibrasyonu-sol-0-ad").props.children).toBe("Sol — profilin iç çıkıntısına (cm)");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-0"), "12,5");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-on-0"), "20");
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula")); });
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/dogrula")?.[1]).toEqual({
    kareKimligi: "k1", olcumler: [{ solCm: 12.5, onCm: 20 }, null, null, null],
  });
  expect((await e.findByTestId("kabin-kalibrasyonu-dogrulama-sonuc")).props.children).toContain("0,4");
});

it("KRİTİK KP15: Örnek ayarları açılınca taban + fantom erişilir ve eski uçları çağırır; kapanınca gizlenir", async () => {
  const e = await ekran("fantom");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e.getByText("Örnek ayarları")).toBeTruthy();
  expect(e.getByTestId("kabin-kalibrasyonu-numune")).toBeTruthy();
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-taban-uzaklik"), "36");
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-taban-uygula")); });
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/taban")?.[1]).toEqual({ lensUzaklikCm: 36 });
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-fantom-kaydet")); });
  expect(mockPost.mock.calls.some((c) => c[0] === "/ai/pro/kalibrasyon/fantom")).toBe(true);
  laterPress();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e.queryByTestId("kabin-kalibrasyonu-taban")).toBeNull();
});

it("KRİTİK KP15 + UX-094 / UX-095: Kabin servisinde elle kalibrasyon notları, Kalibre et, kalibre etmeden devam ve paket erişilir", async () => {
  const e = await ekran();
  servis(e);
  expect(e.getByText("Kabin servisi")).toBeTruthy();
  // paket dışa / içe aktarma yalnız web yüzeyinde çizilir — Gelişmiş içindeki yeri KK1 web testinde
  for (const id of ["kamera", "gorus", "sahne-yok", "elle-ac"]) expect(e.getByTestId(`kabin-kalibrasyonu-${id}`)).toBeTruthy();
  // Göz P3-5, P3-6: kapalı bölümün oku sağa bakar (aşağı ok «açık ama boş» okunuyordu); pencerede kaydırma çubuğu görünür.
  const ok = () => [ChevronRight, ChevronDown].map((I) => within(e.getByTestId("kabin-kalibrasyonu-elle-ac")).UNSAFE_queryAllByType(I).length);
  expect(ok()).toEqual([1, 0]);
  expect(e.getByTestId("kabin-servisi-govde").props.showsVerticalScrollIndicator).toBe(true);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  expect(ok()).toEqual([0, 1]);
  expect(e.getByText("Elle kalibrasyonu gizle")).toBeTruthy();
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-devam-et")); });
  expect(mockPost.mock.calls.some((c) => c[0] === "/ai/pro/kalibrasyon/sahne-yenile")).toBe(true);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-baslat")); });
  await e.findByTestId("kabin-kalibrasyonu-konumlar");
  expect(e.getByTestId("kabin-kalibrasyonu-konum-ekle")).toBeTruthy(); // kalibrasyon karesi elle katında
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  expect(e.queryByTestId("kabin-kalibrasyonu-elle")).toBeNull();
});

it("KRİTİK KP15 + UX-081: kilitliyken kart durum satırına katlanır — temel akış ve katların düğmeleri YOK (pasif kopya da yok)", async () => {
  const e = await ekran("fantom", true);
  expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum")).toBeTruthy();
  for (const id of ["isaret-denetle", "dogrula-baslat", "gelismis-ac", "elle-ac", "baslat", "numune-ac", "taban-uygula", "fantom-kaydet", "devam-et", "yeniden-kare"]) expect(e.queryByTestId(`kabin-kalibrasyonu-${id}`)).toBeNull();
  expect(e.queryByText("AI Pro hazırlığı / seansı sürerken kalibrasyon değiştirilemez.")).toBeNull();
});

it("KP15: 'son oynama' notu yalnız son 24 saatte; eski oynama gösterilmez", async () => {
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: { tarih: yakin(), fark_mm: 4.2 } } });
  const e = await ekran();
  fireEvent.press(await e.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect(e.getByTestId("kabin-kalibrasyonu-oynadi")).toBeTruthy();
  e.unmount();
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: { tarih: "2026-11-01T10:00:00", fark_mm: 4.2 } } });
  const e2 = await ekran();
  fireEvent.press(await e2.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect(e2.queryByTestId("kabin-kalibrasyonu-oynadi")).toBeNull();
  e2.unmount();
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, sonOynama: { tarih: "bozuk", fark_mm: 1 } } });
  const e3 = await ekran();
  fireEvent.press(await e3.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039 + UX-082: kaynak / son oynama "Gelişmiş" katında
  expect(e3.queryByTestId("kabin-kalibrasyonu-oynadi")).toBeNull();
});

it("KP15: kalibrasyon yokken Doğrula ve Örnek ayarları YOK; Gelişmiş (elle kalibrasyon) erişilir; petride fantom özeti yok", async () => {
  mockGet.mockResolvedValue({ var: false, gecerli: false, kaynak: null, hataMetni: "SUNUCU: kalibrasyon yok", isaret: { ...ISARET, gecerli: false, gorunen: 0 } });
  const e = await ekran();
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-numune-ac")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.getByTestId("kabin-kalibrasyonu-durum").props.children).toBe("SUNUCU: kalibrasyon yok");
  e.unmount();
  mockGet.mockResolvedValue(HAZIR);
  const e2 = await ekran("petri");
  expect(e2.getByTestId("kabin-kalibrasyonu-numune-ozet").props.children).toBe("Örnek tabanı +1,5 cm");
});

it("KP15 EN: kat başlıkları ve özet İngilizce", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const e = await ekran("fantom");
  expect(e.getByText("Sample settings")).toBeTruthy();
  expect(e.getByText("Service")).toBeTruthy();
  expect(e.getByTestId("kabin-kalibrasyonu-numune-ozet").props.children).toBe("Sample base +1.5 cm · Phantom 3.0 cm");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  await waitFor(() => expect(e.getByText("Sample settings")).toBeTruthy());
  expect(e.getByText("Cabin service")).toBeTruthy();
});

// ── taşınan bölümlerin eksik alan kolları (KP15'te yerleri değişti; davranış AYNEN) ──────────────────────────────────────────────
it("KP15 kolları: Doğrula karesinde plaka yok + sunucu metni yok → genel hata metni", async () => {
  mockPost.mockImplementation(async (yol: string) =>
    yol === "/ai/pro/kalibrasyon/kare" ? { ...KARE, plaka: { bulundu: false, kuyuSayisi: 0, kareSayisi: 3, metin: null } } : null,
  );
  const e = await ekran();
  servis(e);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula-baslat")); });
  expect((await e.findByTestId("kabin-kalibrasyonu-plaka-yok")).props.children).toBe(i18n.t("ai.kalibrasyon.hata"));
  expect(e.queryByTestId("kabin-kalibrasyonu-sol-0")).toBeNull();
});

it("KP15 kolları: Örnek ayarlarında lens ölçümü yoksa uyarı; yükseltme yoksa 0", async () => {
  mockGet.mockResolvedValueOnce({ ...HAZIR, olculenLensTabanCm: null, tabanYukseltmesiCm: undefined });
  const e = await ekran();
  expect(e.getByTestId("kabin-kalibrasyonu-numune-ozet").props.children).toBe("Örnek tabanı +0,0 cm");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e.getByText(i18n.t("ai.kalibrasyon.taban.lensYok"))).toBeTruthy();
  expect(e.queryByTestId("kabin-kalibrasyonu-taban-uzaklik")).toBeNull();
  e.unmount();
  mockGet.mockResolvedValueOnce({ ...HAZIR, tabanYukseltmesiCm: undefined });
  const e2 = await ekran();
  fireEvent.press(e2.getByTestId("kabin-kalibrasyonu-numune-ac"));
  expect(e2.getByTestId("kabin-kalibrasyonu-taban-durum").props.children).toBe(i18n.t("ai.kalibrasyon.taban.durum", { cm: "0,0" }));
});

it("KP15 kolları: Gelişmiş notları eksik alanlarla (elle kalibrasyon özeti, kamera kimliği yok)", async () => {
  mockGet.mockResolvedValueOnce({ var: true, gecerli: true, kaynak: "elle", kameraAdi: "FHD Camera", isaret: null });
  const e = render(<CabinCalibrationCard model="petri" />);
  fireEvent.press(await e.findByTestId("kabin-kalibrasyonu-gelismis-ac")); // UX-039: kaynak "Gelişmiş" katında
  await e.findByTestId("kabin-kalibrasyonu-elle-kaynak");
  expect(e.getByTestId("kabin-kalibrasyonu-durum").props.children).toBe(
    i18n.t("ai.kalibrasyon.durumVar", { tarih: "—", n: 0, px: "0,00", cm: "—" }), // INC-D-4: boş tarih "—" (tek biçim)
  );
  expect(e.getByTestId("kabin-kalibrasyonu-kamera").props.children).toBe(i18n.t("ai.kalibrasyon.kamera", { ad: "FHD Camera", vidpid: "?" }));
});

it("KP15 kolları: Hesapla sonucunda ölçülmeyen alanlar yazılmaz; sahne denetimi yoksa uyarı", async () => {
  const BOS = {
    gecerli: false, nedenler: [], izdusumHatasiPx: null, olcumUyumuMm: null, yayilimCm: null, konumlar: [], caprazDogrulamaCm: null,
    hesaplananLensCm: null, olculenLensCm: null, lensYatayFarkiCm: null, lensDikeyFarkiCm: null, lensUyarisi: false, gorusAlani: null, sahne: null,
    esikler: { izdusumPx: 3, lensCm: 2, lensDikeyCm: 3, olcumMm: 10, yayilimCm: 20, konumAsgari: 2 },
  };
  let sonuc: unknown = BOS;
  mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/kalibrasyon/kare" ? KARE : yol === "/ai/pro/kalibrasyon/hesapla" ? sonuc : null));
  const e = await ekran();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  for (let k = 0; k < 2; k++) {
    await act(async () => { fireEvent.press(e.getByTestId(k === 0 ? "kabin-kalibrasyonu-baslat" : "kabin-kalibrasyonu-kare-al")); });
    await e.findByTestId("kabin-kalibrasyonu-kare");
    for (const i of [0, 2]) {
      fireEvent.changeText(e.getByTestId(`kabin-kalibrasyonu-sol-${i}`), `${10 + i}`);
      fireEvent.changeText(e.getByTestId(`kabin-kalibrasyonu-on-${i}`), `${20 + i}`);
    }
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-konum-ekle"));
  }
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-hesapla")); });
  await e.findByTestId("kabin-kalibrasyonu-sonuc");
  for (const id of ["izdusum", "uyum", "lens", "sonuc-gorus", "capraz", "kaydet"]) expect(e.queryByTestId(`kabin-kalibrasyonu-${id}`)).toBeNull();
  // HAZIR'da kalibrasyonun sahne denetimi yok → Gelişmiş notunda bir kez; sonucun kendi uyarısı yalnız sonucun sahne denetimi yoksa
  expect(e.getAllByText(i18n.t("ai.kalibrasyon.sahneYok")).length).toBe(1);
  sonuc = { ...BOS, sahne: { oznitelik: 10, denetim: false } };
  laterPress();
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-hesapla")); });
  await waitFor(() => expect(e.getAllByText(i18n.t("ai.kalibrasyon.sahneYok")).length).toBe(2));
});

it("büyük yazıda düğmeler karttan taşmaz: satır kabın eninden geniş olamaz, sığmayan düğme alta iner", async () => {
  const e = await ekran();
  let row = e.getByTestId("kabin-kalibrasyonu-gelismis-ac").parent;
  while (row && StyleSheet.flatten(row.props.style)?.flexWrap !== "wrap") row = row.parent;
  expect(StyleSheet.flatten(row!.props.style)).toMatchObject({ flexShrink: 1, maxWidth: "100%" });
});
