/**
 * TE-14 (c) (istem 120 R1c · tezgâh 15-12 `ekran\kam_14_kalibrasyon_karti.png`, NOTLAR 16:33) — kalibrasyon kartının köşe kutularında
 * yer tutucu "Sol — profilin iç çıkıntısına (cm)" kutuya sığmıyor, birim "(cı" diye KESİLİYORDU; değer yazılınca yer tutucu (ve birimle
 * birlikte) hiç görünmüyordu. SÖZLEŞME: her ölçü kutusunun birimi kutunun YANINDA ayrı ve HER ZAMAN görünür (değer yazılınca da) —
 * köşe (sol / ön × 4) ve lens (sol / ön / taban) kutuları; kutu satırda ESNER (geniş kartta uzun yer tutucu sığar). Yer tutucu metni,
 * erişilebilir ad ve gövde (`solCm` / `onCm`) DEĞİŞMEZ. Sahte yalnız ağ sınırında.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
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
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  await e.findByTestId("kabin-kalibrasyonu-gorus");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-elle-ac"));
  fireEvent.press(await e.findByTestId("kabin-kalibrasyonu-baslat"));
  await e.findByTestId("kabin-kalibrasyonu-kare");
  return e;
}

const metni = (e: ReturnType<typeof render>, id: string) => {
  const c = e.getByTestId(id).props.children;
  return Array.isArray(c) ? c.join("") : String(c);
};

it("KRİTİK TE-14 (c): 4 köşenin sol / ön kutusunda birim 'cm' kutunun yanında AYRI görünür — değer yazılınca da kalır", async () => {
  const e = await kareliEkran();
  for (let i = 0; i < 4; i++) {
    for (const yon of ["sol", "on"]) {
      expect(metni(e, `kabin-kalibrasyonu-${yon}-${i}-birim`)).toBe("cm");
    }
  }
  // Değer yazılınca yer tutucu kaybolur — birim KALMALI (eskiden birim yalnız yer tutucudaydı).
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-0"), "4.5");
  expect(e.getByTestId("kabin-kalibrasyonu-sol-0").props.value).toBe("4.5");
  expect(metni(e, "kabin-kalibrasyonu-sol-0-birim")).toBe("cm");
  // Ad (BG70: kutunun üstünde) / erişilebilir ad AYNEN (KP12 metni değişmez).
  expect(e.getByTestId("kabin-kalibrasyonu-on-3-ad").props.children).toBe("Ön — profilin iç çıkıntısına (cm)");
  expect(e.getByTestId("kabin-kalibrasyonu-on-3").props.accessibilityLabel).toBe("4 Arka-sol Ön — profilin iç çıkıntısına (cm)");
});

it("TE-14 (c) DÜZEN: köşe kutusu satırda ESNER (sabit dar kutu değil) — geniş kartta uzun yer tutucu kesilmez", async () => {
  const e = await kareliEkran();
  const kutu = StyleSheet.flatten(e.getByTestId("kabin-kalibrasyonu-sol-0").props.style);
  expect(kutu.flexGrow).toBe(1);
  expect(kutu.minWidth).toBe(110); // dar ekranda taban genişlik AYNEN
  expect(StyleSheet.flatten(e.getByTestId("kabin-kalibrasyonu-sol-0-alan").props.style)).toMatchObject({ flexGrow: 1, minWidth: 160 }); // DA-50: sıkışmaz
  const sarmal = StyleSheet.flatten(e.getByTestId("kabin-kalibrasyonu-sol-0-olcu").props.style);
  expect(sarmal.flexDirection).toBe("row"); // birim kutunun YANINDA (alt satıra düşmez)
});

it("TE-14 (c) EN: unit shown beside the box", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  const e = await kareliEkran();
  expect(metni(e, "kabin-kalibrasyonu-on-2-birim")).toBe("cm");
  expect(e.getByTestId("kabin-kalibrasyonu-on-2-ad").props.children).toBe("Front — to the profile's inner lip (cm)");
});

it("TE-14 (c): lens kutuları (sol / ön / taban) da birimi ayrı gösterir", async () => {
  const e = await kareliEkran();
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-0"), "4");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-on-0"), "5");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-2"), "4");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-on-2"), "5");
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-konum-ekle"));
  await e.findByTestId("kabin-kalibrasyonu-lens-sol");
  for (const a of ["sol", "on", "taban"]) {
    expect(metni(e, `kabin-kalibrasyonu-lens-${a}-birim`)).toBe("cm");
  }
  expect(e.getByTestId("kabin-kalibrasyonu-lens-taban-ad").props.children).toBe("Taban camına (cm)");
});
