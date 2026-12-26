/**
 * TE-14 (b) (tezgâh 15-12 16:20 → 16:28, `ekran\kam_12_capraz_plaka_isaretAz_bayat.png`): işaretler örtülüyken basılan "İşaretleri
 * denetle"nin "Kabin işaretlerinin çoğu kapalı …" iletisi, sonraki denetimler (sürüş döngüsü / AI Pro'daki "İşaretleri denetle") bütün
 * işaretleri görürken de ekranda KALIYORDU — kart durumu yalnız açılışta okuyordu. SÖZLEŞME (GEÇ GELEN VERİ): kart açıkken durum
 * `ISARET_DURUM_YOKLAMA_MS`'de bir yeniden okunur; sunucudaki SON denetim (`isaret.zaman`) değiştiyse eski denetim iletisi kalkar ve
 * durum satırı yeni denetimden yeniden hesaplanır; aynı denetim sürdükçe ileti KALIR. Düzen `KabinKalibrasyonuKarti.KI1.isaret` ile aynı.
 */
import { act, fireEvent, render } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { ISARET_DURUM_YOKLAMA_MS, KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";
import { TR } from "@/i18n/__tests__/kaynakMetni";

const doldur = (m: string, p: Record<string, string | number>) => Object.entries(p).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(String(v)), m);
const AZ = "SUNUCU: Kabin işaretlerinin çoğu kapalı — halkaların ve taban klipslerinin üstündeki nesneleri kaldırıp yeniden deneyin.";
const ORTULU = { gecerli: false, neden: "isaret_az", eylem: AZ, gorunen: 2, toplam: 9, rmsPx: null, zaman: "2026-12-15T16:20:05", sonOynama: null };
const DURUM_ORTULU = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-15T15:00:00+0300", isaret: ORTULU, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const GORUNUR = { ...ORTULU, gecerli: true, neden: null, eylem: null, gorunen: 9, rmsPx: 5.4, zaman: "2026-12-15T16:28:11" };
const DURUM_GORUNUR = { ...DURUM_ORTULU, isaret: GORUNUR };

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue(DURUM_ORTULU);
  mockPost.mockReset().mockResolvedValue({ isaret: { gecerli: false, yazildi: false, eylem: AZ }, image_base64: null, kareBoyutu: null, durum: DURUM_ORTULU });
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
  await act(async () => {});
}
async function ortuluDenetim() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle")); });
  await act(async () => {});
  expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(AZ); // ön-doğrulama: örtülü denetimin iletisi
  return e;
}

it("KRİTİK TE-14 (b): YENİ denetim bütün işaretleri görünce 'çoğu kapalı' iletisi KALKAR, durum satırı yeni denetimden ('hazır')", async () => {
  const e = await ortuluDenetim();
  mockGet.mockResolvedValue(DURUM_GORUNUR); // 16:28: sürüş döngüsü / AI Pro paneli yeni denetim yaptı
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  expect(e.queryByTestId("kabin-kalibrasyonu-mesaj")).toBeNull();
  expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 9, toplam: 9 }));
  expect(e.queryByText(AZ)).toBeNull();
});

it("KARŞIT TE-14 (b): aynı denetim sürdükçe (sunucuda yeni denetim yok) ileti KALIR; yoklama durmadan sürer", async () => {
  const e = await ortuluDenetim();
  const once = mockGet.mock.calls.length;
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  expect(mockGet.mock.calls.length).toBeGreaterThanOrEqual(once + 2);
  expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(AZ);
});

it("TE-14 (b): kart kapanınca yoklama DURUR (sızıntı yok)", async () => {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  e.unmount();
  const n = mockGet.mock.calls.length;
  await ilerle(ISARET_DURUM_YOKLAMA_MS * 3);
  expect(mockGet.mock.calls.length).toBe(n);
});

it("TE-14 (b) eski backend: denetim zamanı (`isaret.zaman`) yoksa ileti zamansız denetime bağlanır — zamanlı yeni denetim gelince kalkar", async () => {
  const { zaman: _z, ...zamansiz } = ORTULU;
  const DURUM_ZAMANSIZ = { ...DURUM_ORTULU, isaret: zamansiz };
  mockGet.mockResolvedValue(DURUM_ZAMANSIZ);
  mockPost.mockResolvedValue({ isaret: { gecerli: false, yazildi: false, eylem: AZ }, image_base64: null, kareBoyutu: null, durum: DURUM_ZAMANSIZ });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle")); });
  await act(async () => {});
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  expect(e.getByTestId("kabin-kalibrasyonu-mesaj").props.children).toBe(AZ); // aynı (zamansız) denetim → KALIR
  mockGet.mockResolvedValue(DURUM_GORUNUR);
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  expect(e.queryByTestId("kabin-kalibrasyonu-mesaj")).toBeNull();
});
