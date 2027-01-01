// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz incelemesi (YÜKSEK): kabin kamerası «BAĞLI DEĞİL» yazarken hemen altında yeşil «Kabin işaretleri: 8 / 9 görünüyor · konum hazır»
 * duruyordu; o bilgi SON denetimindir. Doz konuma göre önerildiği için yanlış güven verir. KURAL: kamera takılı değilse satır bunu ve son denetimin
 * tarihini söyler, yeşil olmaz; kurulum sihirbazında geçilen adım tik almaz. Kamera geri takılınca (GEÇ GELEN VERİ) eski satır döner; sunucu
 * bilmiyorsa (null, 2.4.5 öncesi) satır aynıdır.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(async () => null),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();

import { CabinCalibrationCard, ISARET_DURUM_YOKLAMA_MS } from "@/components/domain/CabinCalibrationCard";
import { colors } from "@/theme/tokens";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-31T18:05:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-31T18:05:00+0300", isaret: ISARET, olculenLensTabanCm: 38.4, tabanYukseltmesiCm: 0 };
const ACIK = "Kabin işaretleri: 8 / 9 görünüyor · konum hazır";

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset();
});
afterEach(() => jest.useRealTimers());

type Ekran = ReturnType<typeof render>;
const satir = (e: Ekran, id = "kabin-kalibrasyonu-isaret-durum") => {
  const { children, style } = e.getByTestId(id).props;
  return [children, StyleSheet.flatten(style).color];
};
async function kart(durum: unknown) {
  mockGet.mockResolvedValue(durum);
  const e = render(<CabinCalibrationCard model="petri" />);
  await act(async () => {});
  return e;
}

it("KRİTİK: kamera takılı değilken «görünüyor · konum hazır» yazmaz, yeşil olmaz; takılınca kendiliğinden döner", async () => {
  const e = await kart({ ...HAZIR, kameraBagli: false });
  const [metin, renk] = satir(e);
  expect(metin).toMatch(/^Kabin kamerası bağlı değil\. Son denetimde \(.*31.*\) 8 \/ 9 kabin işareti görünüyordu\.$/);
  expect(renk).toBe(colors.warn);
  mockGet.mockResolvedValue({ ...HAZIR, kameraBagli: true });
  await act(async () => { jest.advanceTimersByTime(ISARET_DURUM_YOKLAMA_MS); });
  expect(satir(e)).toEqual([ACIK, colors.good]);
});

it.each([null, undefined])("KARŞIT: sunucu bilmiyorsa (%s) satır eskisi gibi", async (kameraBagli) => {
  expect(satir(await kart({ ...HAZIR, kameraBagli }))).toEqual([ACIK, colors.good]);
});

it("son denetim zaten geçersizse de «görünüyor» denmez", async () => {
  const e = await kart({ ...HAZIR, kameraBagli: false, isaret: { ...ISARET, gecerli: false, gorunen: 2, eylem: "çoğu kapalı" } });
  expect(satir(e)[0]).toContain("2 / 9 kabin işareti görünüyordu");
});

it("KRİTİK: sihirbazda kamera ve işaret adımı geçilse de tik almaz; işaret adımının satırı uyarı renginde", async () => {
  const e = await kart({ ...HAZIR, gecerli: false, kameraBagli: false });
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.queryByTestId("kabin-kurulum-adimlar-1-skipped")).not.toBeNull();
  expect(satir(e, "kabin-kurulum-durum")).toEqual([expect.stringContaining("Kabin kamerası bağlı değil"), colors.warn]);
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.queryByTestId("kabin-kurulum-adimlar-2-skipped")).not.toBeNull();
});

async function gecerliKalibrasyondaSihirbaz(kameraBagli: boolean) {
  const e = await kart({ ...HAZIR, kameraBagli });
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-yeniden"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  return e;
}

it("KRİTİK: kalibrasyon geçerli olsa da kamera takılı değilken işaret adımının satırı yeşil olmaz", async () => {
  expect(satir(await gecerliKalibrasyondaSihirbaz(false), "kabin-kurulum-durum")[1]).toBe(colors.warn);
});

it("KARŞIT: kamera takılı ve işaretler bulunmuşken iki adım da tikli", async () => {
  const e = await gecerliKalibrasyondaSihirbaz(true);
  expect(satir(e, "kabin-kurulum-durum")[1]).toBe(colors.good);
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect([1, 2].map((n) => e.queryByTestId(`kabin-kurulum-adimlar-${n}-done`) !== null)).toEqual([true, true]);
});
