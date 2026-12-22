// Author: mertaygn, cglrgrkn
/**
 * R4b-1 (2.4.2 R4b, istem 136 G2) — kalibrasyon kartında 5 sn'lik yoklama BİR kez başarısız olunca "Numune ayarları" bölümü kayboluyordu.
 * ÖLÇÜLEN (R4b sondası `ZINCIR\R242\r4b\sonda\tekhata.test.tsx`): yoklama yanıtı `null` (zaman aşımı / ağ hatası, `silent`) → `durumUygula(null)`
 * durumu siliyordu → bölüm sonraki yoklamaya dek çizilmiyordu (yazılan değer korunsa da klavye kapanıyor, kullanıcı alanı kaybediyordu).
 * SÖZLEŞME: başarısız okuma (null) SON İYİ DURUMU korur — bölüm ve yazılan değer yerinde kalır; sonraki başarılı okuma durumu yeniler
 * (R4-B.2 kuralı AYNEN: dolu kutuya dokunmaz). Doğrula sonrası yeniden okuma aynı yoldan (`yukle`). Sunucu "kalibrasyon yok"u `null` ile değil
 * `{ var: false }` ile söyler (bu yol değişmez). Düzen `KabinKalibrasyonuKarti.R242R4_B2…` ile aynı; sahte yalnız ağ sınırında.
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

import { ISARET_DURUM_YOKLAMA_MS, KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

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
  mockPost.mockReset();
});
afterEach(() => jest.useRealTimers());

async function yoklama() {
  const once = mockGet.mock.calls.length;
  await act(async () => {
    jest.advanceTimersByTime(ISARET_DURUM_YOKLAMA_MS);
    await Promise.resolve();
  });
  await act(async () => {});
  expect(mockGet.mock.calls.length).toBe(once + 1); // ön-doğrulama: yoklama gerçekten koştu
}
const kalinlik = (e: RenderResult) => e.queryByTestId("kabin-kalibrasyonu-fantom-kalinlik")?.props.value ?? "BÖLÜM YOK";

it("KRİTİK R4b-1: TEK başarısız yoklama (null) bölümü SİLMEZ — yazılan değer ve bölüm yerinde, sonraki yoklama da dokunmaz", async () => {
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-numune-ac")); });
  await act(async () => { fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-fantom-kalinlik"), "4"); });
  mockGet.mockResolvedValueOnce(null);
  await yoklama();
  expect(kalinlik(e)).toBe("4");
  expect(e.getByTestId("kabin-kalibrasyonu-taban")).toBeTruthy();
  await yoklama();
  expect(kalinlik(e)).toBe("4");
});

it("R4b-1: art arda BAŞARISIZ yoklamalarda durum metni son iyi durumda kalır; başarılı yoklama yeniler (TE-14 b AYNEN)", async () => {
  const e = render(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  const metin = () => e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children as string;
  const ilk = metin();
  mockGet.mockResolvedValue(null);
  await yoklama();
  await yoklama();
  expect(metin()).toBe(ilk);
  mockGet.mockResolvedValue({ ...DURUM, isaret: { ...ISARET, gorunen: 7, zaman: "2026-12-15T16:30:00" } });
  await yoklama();
  expect(metin()).not.toBe(ilk);
});
