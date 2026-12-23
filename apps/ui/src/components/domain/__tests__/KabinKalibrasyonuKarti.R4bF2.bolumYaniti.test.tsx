// Author: mertaygn, cglrgrkn
/**
 * R4b-F.2 (2.4.2 R4b FARK incelemesi, DÜŞÜK) — bir bölümün eylemi ÖTEKİ bölümde silinmiş değeri geri doldurmaz; istek sürerken yazılan ezilmez.
 * ÖLÇÜLEN (R4b sondası `F_sonda\kart.test.tsx`): S5 — tümör derinliği silinip örnek tabanında "Uygula" → derinlik kutusuna 1.5 geri
 * geliyordu (yanıt eylem kipinde `durumUygula` → boş kutuların HEPSİ dolar); S2 — Kaydet isteği sürerken "2" → "2.5" yapılınca kutu "2"ye
 * dönüyordu. 2.4.1'de bu iki düğme kutulara hiç dokunmuyordu. SÖZLEŞME: fantom Kaydet / taban Uygula yanıtı YALNIZ kendi bölümünün
 * kutularını (fantom: dört kutu, taban: uzaklık) sunucudaki değerle yazar (R4-B.2: kayıtlı değer
 * görünür); öteki bölümde kullanıcının sildiği değer geri gelmez; ilk kez gelen alan yine yazılır (GEÇ GELEN VERİ). İşaretleri denetle
 * (kullanıcı eylemi, R4-B.2) boş kutuyu doldurmayı SÜRDÜRÜR. İstek sürerken fantom ve taban kutuları kilitli. Düzen `KabinKalibrasyonuKarti.R242R4_B2…` ile aynı; sahte yalnız ağ sınırında.
 */
import { act, fireEvent, render, type RenderResult } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.4, zaman: "2026-12-15T16:28:11", sonOynama: null };
const DURUM = {
  var: true,
  gecerli: true,
  kaynak: "isaret",
  tarih: "2026-12-15T15:00:00+0300",
  isaret: ISARET,
  olculenLensTabanCm: 38.8,
  olculenLensCm: { sol: 26, on: 11.5, taban: 38.8 },
  tabanYukseltmesiCm: 0,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1.5, boyCm: [9.9, 8.6] },
};

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset().mockResolvedValue({ durum: DURUM });
});
afterEach(() => jest.useRealTimers());

async function bas(e: RenderResult, id: string) {
  { const d = servisteBul(e, `kabin-kalibrasyonu-${id}`); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
}
async function yaz(e: RenderResult, id: string, metin: string) {
  await act(async () => { fireEvent.changeText(e.getByTestId(`kabin-kalibrasyonu-${id}`), metin); });
}
const kutu = (e: RenderResult, id: string) => e.getByTestId(`kabin-kalibrasyonu-${id}`).props.value as string;
const ALANLAR = ["fantom-kalinlik", "fantom-derinlik", "fantom-boy", "fantom-en", "taban-uzaklik"];
const kutular = (e: RenderResult) => ALANLAR.map((a) => kutu(e, a));
const yazilabilir = (e: RenderResult) => ALANLAR.map((a) => e.getByTestId(`kabin-kalibrasyonu-${a}`).props.editable as boolean);

async function numuneAcik() {
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  // UX-034: fantom kalınlığı yokken "Örnek ayarları" kendiliğinden açılır — kapalıysa aç
  if (!e.queryByTestId("kabin-kalibrasyonu-numune")) await bas(e, "numune-ac");
  return e;
}

it("KRİTİK R4b-F.2 (S5): taban Uygula, SİLİNMİŞ fantom derinliğini geri DOLDURMAZ; taban kutusu sunucudaki değeri gösterir", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-derinlik", "");
  await yaz(e, "taban-uzaklik", "36,84");
  mockPost.mockResolvedValue({ durum: { ...DURUM, tabanYukseltmesiCm: 1.96 } });
  await bas(e, "taban-uygula");
  expect(kutular(e)).toEqual(["3", "", "9.9", "8.6", "36.8"]);
});

it("KRİTİK R4b-F.2: fantom Kaydet, SİLİNMİŞ taban uzaklığını geri DOLDURMAZ; fantom kutuları sunucudaki değeri gösterir", async () => {
  const e = await numuneAcik();
  await yaz(e, "taban-uzaklik", "");
  await yaz(e, "fantom-kalinlik", "4");
  mockPost.mockResolvedValue({ durum: { ...DURUM, fantom: { kalinlikCm: 4, tumorDerinligiCm: 1.5, boyCm: [9.9, 8.6] } } });
  await bas(e, "fantom-kaydet");
  expect(kutular(e)).toEqual(["4", "1.5", "9.9", "8.6", ""]);
});

it("KRİTİK R4b-F.2 (S2): Kaydet SÜRERKEN fantom ve taban kutuları KİLİTLİ; yanıt gelince açılır, kutu sunucudaki değeri gösterir", async () => {
  const e = await numuneAcik();
  let coz: (v: unknown) => void = () => {};
  mockPost.mockImplementation(() => new Promise((c) => { coz = c; }));
  await yaz(e, "fantom-derinlik", "2");
  expect(yazilabilir(e)).toEqual([true, true, true, true, true]);
  await bas(e, "fantom-kaydet");
  expect(yazilabilir(e)).toEqual([false, false, false, false, false]);
  await act(async () => { coz({ durum: { ...DURUM, fantom: { kalinlikCm: 3, tumorDerinligiCm: 2, boyCm: [9.9, 8.6] } } }); });
  await act(async () => {});
  expect(yazilabilir(e)).toEqual([true, true, true, true, true]);
  expect(kutular(e)).toEqual(["3", "2", "9.9", "8.6", "38.8"]);
});

it("GEÇ GELEN VERİ: açılışta fantom ayarı GELMEMİŞKEN taban Uygula yanıtındaki fantom değerleri YİNE yazılır (hiç gelmemiş alan)", async () => {
  mockGet.mockReset().mockResolvedValueOnce({ ...DURUM, fantom: undefined }).mockResolvedValue(null);
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  // UX-034: fantom ayarı yokken kat KENDİLİĞİNDEN açık — kapalıysa aç
  if (!e.queryByTestId("kabin-kalibrasyonu-numune")) await bas(e, "numune-ac");
  expect(kutular(e)).toEqual(["", "", "", "", "38.8"]);
  await yaz(e, "taban-uzaklik", "36,84");
  mockPost.mockResolvedValue({ durum: { ...DURUM, tabanYukseltmesiCm: 1.96 } });
  await bas(e, "taban-uygula");
  expect(kutular(e)).toEqual(["3", "1.5", "9.9", "8.6", "36.8"]);
});

it("KARŞIT (R4-B.2 AYNEN): İşaretleri denetle (kullanıcı eylemi) boş kutuyu sunucudaki değerle DOLDURUR — kayıt değil, denetim", async () => {
  const e = await numuneAcik();
  await yaz(e, "fantom-derinlik", "");
  mockPost.mockResolvedValue({ isaret: { gecerli: true, yazildi: false, eylem: null }, image_base64: null, kareBoyutu: null, durum: DURUM });
  await bas(e, "isaret-denetle");
  expect(kutu(e, "fantom-derinlik")).toBe("1.5");
});
