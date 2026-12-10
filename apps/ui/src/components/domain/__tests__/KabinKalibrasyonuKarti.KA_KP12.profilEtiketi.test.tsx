/**
 * KA KP12 (istem 112 · Y472 (1)) — kalibrasyon kartında köşe / lens kutuları ve ölçü açıklaması ALÜMİNYUM PROFİLİN İÇ ÇIKINTISINI söyler
 * ("Sol / Ön cama" değil — çerçeve profil çıkıntısı referanslı, KI2). Kör bölge notu "ön profil çıkıntısından". Gövde / hesap DEĞİŞMEZ
 * (alan adları `solCm` / `onCm`). Beklenen metinler BURADA sabit. Sahte yalnız ağ sınırında.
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

const KARE = {
  kareKimligi: "k1",
  genislik: 1920,
  yukseklik: 1080,
  image_base64: "QUJD",
  plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 3, metin: null },
};
const ELLE = {
  var: true, gecerli: true, kaynak: "elle", tarih: "2026-11-10T15:00:00+0300", konumSayisi: 2, izdusumHatasiPx: 1.6, lensFarkiCm: 2.5,
  gorusAlani: { on: 4, arka: 2.5, sol: 0, sag: 0 }, sahneDenetimi: true, eski: false, tabanYukseltmesiCm: 0,
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(ELLE);
  mockPost.mockReset().mockImplementation(async (yol: string) => (yol === "/ai/pro/kalibrasyon/kare" ? KARE : null));
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

async function kareliEkran() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac")); // KA KP15: elle kalibrasyon + notlar "Gelişmiş" katında
  await e.findByTestId("kabin-kalibrasyonu-gorus");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  fireEvent.press(await e.findByTestId("kabin-kalibrasyonu-baslat"));
  await e.findByTestId("kabin-kalibrasyonu-kare");
  return e;
}

it("KRİTİK KP12: köşe kutuları ve ölçü açıklaması PROFİLİN İÇ ÇIKINTISINI söyler (cam değil); kör bölge ön profil çıkıntısından", async () => {
  const e = await kareliEkran();
  expect(e.getByTestId("kabin-kalibrasyonu-sol-0").props.placeholder).toBe("Sol — profilin iç çıkıntısına (cm)");
  expect(e.getByTestId("kabin-kalibrasyonu-on-0").props.placeholder).toBe("Ön — profilin iç çıkıntısına (cm)");
  expect(e.getByText(/alüminyum profilin İÇ ÇIKINTISINA uzaklığını cm olarak girin \(cama değil/)).toBeTruthy();
  expect(e.getByTestId("kabin-kalibrasyonu-gorus").props.children).toBe(
    "Kamera tabanda ön profil çıkıntısından ilk ~4.0 cm'yi görmüyor (kör bölge) — numuneyi halkaların içine koyun.",
  );
  expect(e.queryByText(/cama \(cm\)|sol cama ve ön cama/)).toBeNull();
});

it("KP12 EN: profile inner lip labels", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const e = await kareliEkran();
  expect(e.getByTestId("kabin-kalibrasyonu-sol-0").props.placeholder).toBe("Left — to the profile's inner lip (cm)");
  expect(e.getByTestId("kabin-kalibrasyonu-on-0").props.placeholder).toBe("Front — to the profile's inner lip (cm)");
  expect(e.getByText(/INNER LIP of the left and front aluminium profiles/)).toBeTruthy();
});
