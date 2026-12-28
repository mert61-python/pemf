// Author: mertaygn, cglrgrkn
/**
 * BG70 — kabin ölçüleri Türkçede noktayla geliyordu (0.75, 12.83); fantom kutuları dolunca hangi kutunun ne olduğu görünmüyordu (ad yalnız
 * boş kutunun içindeydi). Ölçüler dilin ondalık işaretiyle, ad kutunun üstünde. Kaydedilen sayı değişmez. Sahte yalnız ağ.
 */
import { act, fireEvent, render } from "@testing-library/react-native";

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { measureText } from "@/utils/measureText";

const depo = { setItem: async () => undefined };
const DURUM = {
  var: true, gecerli: true, kaynak: "elle", tarih: "2026-12-15T15:00:00+0300", konumSayisi: 2, izdusumHatasiPx: 1.61, lensFarkiCm: 2.5,
  olculenLensTabanCm: 38.83, tabanYukseltmesiCm: 0.75, fantom: { kalinlikCm: 2.25, tumorDerinligiCm: 0.75, boyCm: [12.83, 8.125] },
};
const BOXES = { "fantom-kalinlik": "Kalınlık (cm)", "fantom-derinlik": "Tümör derinliği (cm)", "fantom-boy": "Boy (cm)", "fantom-en": "En (cm)", "taban-uzaklik": "Lens → örnek tabanı (cm)" };

afterEach(async () => { __bayrakTestiAyarla(null); await act(async () => { await dilSec("tr", depo); }); });

async function open() {
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset().mockResolvedValue({ durum: DURUM });
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => undefined);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac")); });
  return e;
}
const values = (e: Awaited<ReturnType<typeof open>>) => Object.keys(BOXES).map((k) => e.getByTestId(`kabin-kalibrasyonu-${k}`).props.value);

it("KRİTİK: kutular virgülle dolar ve dolu kutunun adı üstünde durur", async () => {
  const e = await open();
  expect(values(e)).toEqual(["2,25", "0,75", "12,83", "8,125", "38,1"]);
  for (const [k, name] of Object.entries(BOXES)) {
    expect(e.getByTestId(`kabin-kalibrasyonu-${k}-ad`).props.children).toBe(name);
    expect(e.getByTestId(`kabin-kalibrasyonu-${k}`).props.accessibilityLabel).toBe(name);
  }
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac")); });
  expect(e.getByTestId("kabin-kalibrasyonu-durum").props.children).toContain("izdüşüm 1,61 px · lens farkı 2,5 cm");
});

it("KRİTİK: virgüllü değer olduğu gibi kaydedilir — ölçü yuvarlanmaz", async () => {
  const e = await open();
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-fantom-kaydet")); });
  expect(mockPost.mock.calls[0][1]).toMatchObject({ kalinlikCm: 2.25, boyCm: 12.83, enCm: 8.125 });
});

it("İngilizcede nokta", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec("en", depo); });
  expect(values(await open())).toEqual(["2.25", "0.75", "12.83", "8.125", "38.1"]);
});

it("measureText: sondaki sıfırlar atılır, tam sayı bozulmaz", () => {
  expect([measureText(8), measureText(10), measureText(100, 0), measureText(7.5), measureText(0.75), measureText(12.836)]).toEqual(["8", "10", "100", "7,5", "0,75", "12,84"]);
});
