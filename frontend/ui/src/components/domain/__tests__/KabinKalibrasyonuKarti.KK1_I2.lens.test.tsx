// Author: mertaygn, cglrgrkn
/**
 * KK1 f (istem 65, YG2 İ2 — sahip "çoğunlukla kamerayı hareket ettirmiyoruz"): kamera kalibrasyonunda LENS konumu kutuları (sol / ön /
 * taban cm) SON kaydedilen kalibrasyonda ölçülen değerlerle DOLU gelir ve "son kalibrasyondan" diye etiketlenir; kullanıcı değiştirince
 * etiket kalkar; ölçülen lens yoksa kutular boş ve etiketsiz (bugünkü gibi). PLAKA köşe kutuları DOLU GELMEZ (her seferinde ölçülür).
 * Sayı gösterimi dile göre (TR "26,0", EN "26.0"); gövdeye giden değer sayı. Telefon yüzeyinde (native) taşıma bölümü ÇİZİLMEZ.
 * SAHTE yalnız ağ sınırında (`apiClient`).
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const t = (k: string, o?: Record<string, unknown>): string => (i18n.t as unknown as (a: string, b?: object) => string)(k, o);

let kareNo = 0;
const kare = () => ({
  kareKimligi: `k${++kareNo}`,
  genislik: 1920,
  yukseklik: 1080,
  image_base64: "QUJD",
  plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 3, metin: null },
});
const DURUM = (ek: Record<string, unknown> = {}) => ({
  var: true,
  gecerli: true,
  tarih: "2026-11-13T14:45:00",
  konumSayisi: 2,
  izdusumHatasiPx: 1.2,
  lensFarkiCm: 2.5,
  olculenLensTabanCm: 36.5,
  olculenLensCm: { sol: 26, on: 11.5, taban: 36.5 },
  tabanYukseltmesiCm: 0,
  alanKalibrasyonu: { var: true, gecerli: true, kimlik: "e6f0971a52f6d6a0" },
  kabinKimligi: { durum: "ayni", kalibrasyon: "K1", bagli: "K1", onaylandi: false },
  ...ek,
});

beforeEach(() => {
  kareNo = 0;
  mockGet.mockReset();
  mockPost.mockReset().mockImplementation(async (yol: string) => (yol === "/ai/pro/kalibrasyon/kare" ? kare() : null));
});
afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

async function lensAdimi(ekran: ReturnType<typeof render>) {
  fireEvent.press(await ekran.findByTestId("kabin-kalibrasyonu-baslat"));
  await ekran.findByTestId("kabin-kalibrasyonu-kare");
  for (const i of [0, 2]) {
    expect(ekran.getByTestId(`kabin-kalibrasyonu-sol-${i}`).props.value).toBe(""); // plaka köşeleri DOLU GELMEZ
    fireEvent.changeText(ekran.getByTestId(`kabin-kalibrasyonu-sol-${i}`), `${10 + i}`);
    fireEvent.changeText(ekran.getByTestId(`kabin-kalibrasyonu-on-${i}`), `${20 + i}`);
  }
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-konum-ekle"));
  await ekran.findByTestId("kabin-kalibrasyonu-konum-0");
}

it("KRİTİK İ2: lens kutuları SON kalibrasyonun ölçülen değerleriyle dolu + 'son kalibrasyondan' etiketi; değiştirince etiket kalkar", async () => {
  mockGet.mockResolvedValue(DURUM());
  const ekran = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon "Gelişmiş" katında
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-elle-ac")); // KI1: eski (cetvelli) akış "Elle kalibrasyon" bölümünde
  await lensAdimi(ekran);
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-sol").props.value).toBe("26,0");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-on").props.value).toBe("11,5");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-taban").props.value).toBe("36,5");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-son").props.children).toBe(t("ai.kalibrasyon.lensSonKalibrasyondan"));
  fireEvent.changeText(ekran.getByTestId("kabin-kalibrasyonu-lens-on"), "12");
  expect(ekran.queryByTestId("kabin-kalibrasyonu-lens-son")).toBeNull();
  fireEvent.changeText(ekran.getByTestId("kabin-kalibrasyonu-lens-on"), "11,5");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-son")).toBeTruthy(); // aynı değere dönünce yine "son kalibrasyondan"
});

it("İngilizce: lens kutuları EN ondalık biçimiyle ('26.0'), etiket EN", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  mockGet.mockResolvedValue(DURUM());
  const ekran = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon "Gelişmiş" katında
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-elle-ac")); // KI1: eski (cetvelli) akış "Elle kalibrasyon" bölümünde
  await lensAdimi(ekran);
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-sol").props.value).toBe("26.0");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-son").props.children).toBe(
    "From the last calibration (measured values) — use them as they are if the camera has not moved.",
  );
});

it("ölçülen lens YOKSA kutular boş ve etiketsiz (bugünkü gibi); taşıma bölümü telefonda ÇİZİLMEZ", async () => {
  mockGet.mockResolvedValue(DURUM({ olculenLensCm: null }));
  const ekran = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon "Gelişmiş" katında
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-elle-ac")); // KI1: eski (cetvelli) akış "Elle kalibrasyon" bölümünde
  await lensAdimi(ekran);
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-sol").props.value).toBe("");
  expect(ekran.queryByTestId("kabin-kalibrasyonu-lens-son")).toBeNull();
  expect(ekran.queryByTestId("kabin-kalibrasyonu-paket")).toBeNull();
});

it("kullanıcının yazdığı lens değeri durum yenilenince EZİLMEZ", async () => {
  mockGet.mockResolvedValueOnce(DURUM({ olculenLensCm: null })).mockResolvedValue(DURUM());
  mockPost.mockImplementation(async (yol: string) =>
    yol === "/ai/pro/kalibrasyon/kare" ? kare() : yol === "/ai/pro/kalibrasyon/dogrula" ? { farkCm: [0.5], merkezFarkCm: 0.5, gecti: true, esikCm: 2 } : null,
  );
  const ekran = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon "Gelişmiş" katında
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-elle-ac")); // KI1: eski (cetvelli) akış "Elle kalibrasyon" bölümünde
  await lensAdimi(ekran);
  fireEvent.changeText(ekran.getByTestId("kabin-kalibrasyonu-lens-sol"), "30");
  // Doğrula durumu yeniden yükler (yukle) → ölçülen lens gelir ama kullanıcının girdisi korunur
  fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-dogrula-baslat"));
  await ekran.findByTestId("kabin-kalibrasyonu-kare");
  fireEvent.changeText(ekran.getByTestId("kabin-kalibrasyonu-sol-0"), "10");
  fireEvent.changeText(ekran.getByTestId("kabin-kalibrasyonu-on-0"), "20");
  await act(async () => {
    fireEvent.press(ekran.getByTestId("kabin-kalibrasyonu-dogrula"));
  });
  expect(mockGet).toHaveBeenCalledTimes(2);
  jest.spyOn(Date, "now").mockReturnValue(Date.now() + 1000); // aynı düğmeye 400 ms içinde ikinci basış yutulur (çift dokunma koruması); hızlı makinede sınav bu süreden önce geliyordu
  await lensAdimi(ekran);
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-sol").props.value).toBe("30");
  expect(ekran.getByTestId("kabin-kalibrasyonu-lens-on").props.value).toBe("");
  expect(ekran.queryByTestId("kabin-kalibrasyonu-lens-son")).toBeNull();
});
