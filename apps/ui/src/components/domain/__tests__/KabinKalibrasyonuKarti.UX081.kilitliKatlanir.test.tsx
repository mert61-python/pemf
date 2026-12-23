// Author: mertaygn, cglrgrkn
/**
 * UX-081 (istem 136B G5b-3a, B1 AZ; mercek B): hazırlıkta iki "İşaretleri denetle" vardı — kartta pasif ve soluk olanı (ilk görülen;
 * basınca bir şey olmuyordu) + panel şeridinde etkin olanı. SÖZLEŞME: kilitliyken (hazırlık / seans) kart DURUM SATIRINA katlanır —
 * başlık + durum + doğruluk uyarıları (eski kalibrasyon, fantom kalınlığı eksik) KALIR; düğme yok, istek yok; yoklama sürer (geç gelen
 * durum katlı satırda da yenilenir — S-242.5). Kilitsiz kartta TEK "İşaretleri denetle". Y556: hazırlıkta ekran kısalır, tık artmaz.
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

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-03T22:00:00+0300", isaret: ISARET, tabanYukseltmesiCm: 1.5,
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1, boyCm: [10, 8] } };

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockResolvedValue(null);
});
afterEach(() => jest.useRealTimers());

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return u;
}

it("KRİTİK UX-081: kilitliyken kart katlı — durum satırı VAR, hiçbir düğme / açıklama / kat YOK, istek gitmez", async () => {
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" kilitli />);
  expect(u.queryByTestId("kabin-kalibrasyonu-isaret-durum")?.props.children).toBe("Kabin işaretleri: 8 / 9 görünüyor · konum hazır");
  expect(u.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeNull();
  expect(u.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).toBeNull();
  expect(u.queryByTestId("kabin-kalibrasyonu-gelismis-ac")).toBeNull();
  expect(u.queryByTestId("kabin-kalibrasyonu-numune-ac")).toBeNull();
  expect(u.queryByText(/kalibrasyon değiştirilemez/)).toBeNull();
  expect(u.UNSAFE_queryAllByProps({ accessibilityRole: "button" })).toHaveLength(0);
  expect(mockPost).not.toHaveBeenCalled();
});

it("KRİTİK UX-081: katlı kartta doğruluk uyarıları KALIR — eski kalibrasyon + fantom kalınlığı eksik", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, eski: true, eskiTarih: "2026-11-01T10:00:00", fantom: null });
  const onFantomEksik = jest.fn();
  const u = await ciz(<KabinKalibrasyonuKarti model="fantom" kilitli onFantomEksik={onFantomEksik} />);
  expect(u.queryByTestId("kabin-kalibrasyonu-eski")).not.toBeNull();
  expect(u.queryByTestId("kabin-kalibrasyonu-fantom-eksik")).not.toBeNull();
  expect(onFantomEksik).toHaveBeenLastCalledWith(true);
  expect(String(u.queryByTestId("kabin-kalibrasyonu-eski")?.props.children)).toMatch(/01\.11\.2026 10:00/); // INC-D-4 tek tarih biçimi
});

it("UX-081: eski kalibrasyonun tarihi bilinmiyorsa da uyarı katlı kartta KALIR", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, eski: true });
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" kilitli />);
  expect(u.queryByTestId("kabin-kalibrasyonu-eski")).not.toBeNull();
});

it("UX-081 GEÇ GELEN VERİ: katlıyken yoklama sürer — sonradan gelen durum katlı satırda yeniden çizilir", async () => {
  mockGet.mockResolvedValueOnce({ ...HAZIR, isaret: { ...ISARET, gorunen: 3, gecerli: false, eylem: "Yeterli işaret görülmedi." } });
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" kilitli />);
  expect(String(u.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children)).toMatch(/3 \/ 9/);
  await act(async () => { jest.advanceTimersByTime(6000); await Promise.resolve(); await Promise.resolve(); });
  expect(u.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe("Kabin işaretleri: 8 / 9 görünüyor · konum hazır");
});

it("KARŞIT UX-081 + G5b-3b: kilitsiz kartta Servis › açıcısı; serviste TEK 'İşaretleri denetle' + açıklama", async () => {
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" />);
  expect(u.queryAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(0); // kabin hazır: günlük kartta düğme yok
  expect(u.queryByTestId("kabin-kalibrasyonu-gelismis-ac")).not.toBeNull();
  fireEvent.press(u.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(u.queryAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
  expect(u.queryByText(/kabinin sabit işaretlerinden/)).not.toBeNull();
});

it("UX-046: kart 'kalibrasyon yok'u (var: false) ebeveyne bildirir; geçerli kalibrasyonda ve okunamayan durumda false", async () => {
  const onYok = jest.fn();
  mockGet.mockResolvedValue({ var: false, gecerli: false, isaret: null });
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" onKalibrasyonYok={onYok} />);
  expect(onYok).toHaveBeenLastCalledWith(true);
  u.unmount();
  const onYok2 = jest.fn();
  mockGet.mockResolvedValue(null);
  const u2 = await ciz(<KabinKalibrasyonuKarti model="petri" onKalibrasyonYok={onYok2} />);
  expect(onYok2).toHaveBeenLastCalledWith(false);
  expect(onYok2).not.toHaveBeenCalledWith(true);
  u2.unmount();
  const onYok3 = jest.fn();
  mockGet.mockResolvedValue(HAZIR);
  await ciz(<KabinKalibrasyonuKarti model="petri" onKalibrasyonYok={onYok3} />);
  expect(onYok3).not.toHaveBeenCalledWith(true);
});

it("UX-080: kapı 'kamera oynamış' derken (kameraOynamis) katlı durum satırı yeşil 'konum hazır' DEMEZ — uyarı rengiyle neden", async () => {
  const u = await ciz(<KabinKalibrasyonuKarti model="petri" kilitli kameraOynamis />);
  const satir = u.queryByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(String(satir?.props.children)).toMatch(/Kamera yerinden oynamış/);
  expect(String(satir?.props.children)).not.toMatch(/konum hazır/);
  u.unmount();
  const u2 = await ciz(<KabinKalibrasyonuKarti model="petri" kilitli />);
  expect(u2.queryByTestId("kabin-kalibrasyonu-isaret-durum")?.props.children).toBe("Kabin işaretleri: 8 / 9 görünüyor · konum hazır");
});
