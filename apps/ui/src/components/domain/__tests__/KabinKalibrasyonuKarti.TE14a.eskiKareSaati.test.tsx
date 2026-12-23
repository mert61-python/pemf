/**
 * TE-14 (a) (istem 120 R1c · tezgâh 15-12 16:16, `ekran\kam_4_ustte_eski_kare.png` + `kam_3_karanlik.png`): oda karardıktan sonra üstteki
 * "İşaretleri denetle" karesi (aydınlık, 7 / 9 işaretli) saatsiz duruyor, canlı görüntü sanılıyordu; "Görüntü çok karanlık" iletisi
 * KIRMIZIYDI. SÖZLEŞME: kare denetim saatiyle yazılır ve "canlı değil" der; `ISARET_KARE_TAZE_MS` dolunca ya da sunucuda DAHA YENİ denetim
 * görülünce "ESKİ görüntü — <saat>" (sarı + soluk kare); yeniden denetlenince taze. Görüntü kalitesi iletisi sarı, plaka bulunamadı kırmızı.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import i18n from "i18next";
import { ISARET_DURUM_YOKLAMA_MS, ISARET_KARE_TAZE_MS, KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};
import { colors } from "@/theme/tokens";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 7, toplam: 9, rmsPx: 5.4, zaman: "2026-12-15T16:14:32+0300", sonOynama: null };
const DURUM = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-15T15:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const yeniDenetim = (zaman: string) => ({ ...DURUM, isaret: { ...ISARET, zaman } });
const denetimYaniti = (durum: object) => ({ isaret: { gecerli: true, yazildi: false, eylem: null }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum });

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset().mockResolvedValue(denetimYaniti(DURUM));
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
  await act(async () => {});
}
type E = ReturnType<typeof render>;
async function denetle(e: E) {
  { const d = servisteBul(e, "kabin-kalibrasyonu-isaret-denetle"); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
}
async function ac() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}
const saatMetni = (e: E) => String(e.getByTestId("kabin-kalibrasyonu-isaret-kare-saati").props.children);
const stil = (e: E, id: string) => StyleSheet.flatten(e.getByTestId(id).props.style) as { color?: string; opacity?: number };

it("KRİTİK TE-14 (a): denetim karesi SAATİYLE yazılır ('canlı değil'); süre dolunca 'ESKİ görüntü — <saat>' + sarı + soluk", async () => {
  const e = await ac();
  await denetle(e);
  expect(saatMetni(e)).toBe("Denetim anındaki görüntü — 16:14:32 (canlı değil)");
  expect(stil(e, "kabin-kalibrasyonu-isaret-kare").opacity).toBeUndefined();
  await ilerle(ISARET_KARE_TAZE_MS);
  expect(saatMetni(e)).toBe("⚠ ESKİ görüntü — 16:14:32 denetiminden, canlı değil. Güncel görüntü için \"İşaretleri denetle\" düğmesine basın.");
  expect(stil(e, "kabin-kalibrasyonu-isaret-kare-saati").color).toBe(colors.warning);
  expect(stil(e, "kabin-kalibrasyonu-isaret-kare").opacity).toBeLessThan(1);
});

it("GEÇ GELEN VERİ TE-14 (a): sunucuda daha yeni denetim görülünce (sürüş döngüsü) kare SÜRE DOLMADAN eskidir", async () => {
  const e = await ac();
  await denetle(e);
  mockGet.mockResolvedValue(yeniDenetim("2026-12-15T16:14:37+0300"));
  await ilerle(ISARET_DURUM_YOKLAMA_MS);
  expect(saatMetni(e)).toContain("ESKİ görüntü — 16:14:32");
});

it("TE-14 (a): yeniden denetlenince kare taze (yeni saat) ve süre baştan sayılır", async () => {
  const e = await ac();
  await denetle(e);
  await ilerle(ISARET_KARE_TAZE_MS);
  const d2 = yeniDenetim("2026-12-15T16:20:05+0300");
  mockGet.mockResolvedValue(d2);
  mockPost.mockResolvedValue({ ...denetimYaniti(d2), image_base64: "REVG" });
  await denetle(e);
  expect(saatMetni(e)).toBe("Denetim anındaki görüntü — 16:20:05 (canlı değil)");
  await ilerle(ISARET_KARE_TAZE_MS - 1000);
  expect(saatMetni(e)).toContain("Denetim anındaki");
  await ilerle(1000);
  expect(saatMetni(e)).toContain("ESKİ görüntü — 16:20:05");
});

it("TE-14 (a): süre dolmadan yeniden denetlenirse ÖNCEKİ karenin süresi yeni kareyi eskitmez", async () => {
  const e = await ac();
  await denetle(e);
  await ilerle(ISARET_KARE_TAZE_MS - 5000);
  const d2 = yeniDenetim("2026-12-15T16:14:42+0300");
  mockGet.mockResolvedValue(d2);
  mockPost.mockResolvedValue({ ...denetimYaniti(d2), image_base64: "REVG" });
  await denetle(e);
  await ilerle(6000); // ilk karenin 15 sn'si doldu, ikincinin dolmadı
  expect(saatMetni(e)).toBe("Denetim anındaki görüntü — 16:14:42 (canlı değil)");
});

it("KARŞIT TE-14 (a): denetim kare döndürmezse saat satırı da yok; denetim zamanı vermeyen eski backend'de karenin geldiği saat yazılır", async () => {
  mockPost.mockResolvedValue({ ...denetimYaniti(DURUM), image_base64: null, kareBoyutu: null });
  const e = await ac();
  await denetle(e);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare-saati")).toBeNull();
  const { zaman: _z, ...zamansiz } = ISARET;
  const d = { ...DURUM, isaret: zamansiz };
  mockGet.mockResolvedValue(d);
  mockPost.mockResolvedValue(denetimYaniti(d));
  jest.setSystemTime(new Date(2026, 11, 15, 16, 30, 7));
  await denetle(e);
  expect(saatMetni(e)).toBe("Denetim anındaki görüntü — 16:30:07 (canlı değil)");
});

it("TE-14 (a) EN: old image line in English", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  try {
    const e = await ac();
    await denetle(e);
    await ilerle(ISARET_KARE_TAZE_MS);
    expect(saatMetni(e)).toContain("OLD image — from the 16:14:32 check, not live");
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});

describe("Doğrula karesi iletisinin rengi", () => {
  const KARE = { kareKimligi: "k1", genislik: 1280, yukseklik: 720, image_base64: "QUJD" };
  const KARANLIK = "Görüntü çok karanlık — kabin ışığını açın; ölçüm ışık gelince sürer.";
  async function dogrulaKaresi(plaka: object) {
    mockPost.mockResolvedValue({ ...KARE, plaka: { bulundu: false, kuyuSayisi: 0, kareSayisi: 4, ...plaka } });
    const e = await ac();
    { const d = servisteBul(e, "kabin-kalibrasyonu-dogrula-baslat"); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
    await act(async () => {});
    return e;
  }
  it("KRİTİK TE-14 (a): 'Görüntü çok karanlık' SARI uyarı (kırmızı hata değil)", async () => {
    const e = await dogrulaKaresi({ neden: "kalite:karanlik", metin: KARANLIK });
    expect(e.getByTestId("kabin-kalibrasyonu-plaka-yok").props.children).toBe(KARANLIK);
    expect(stil(e, "kabin-kalibrasyonu-plaka-yok").color).toBe(colors.warning);
  });
  it("KARŞIT TE-14 (a): plaka bulunamadı / geometri reddi kırmızı KALIR", async () => {
    const e = await dogrulaKaresi({ neden: "geometri", metin: "Plaka bulunamadı" });
    expect(stil(e, "kabin-kalibrasyonu-plaka-yok").color).toBe(colors.danger);
    const e2 = await dogrulaKaresi({ metin: "Plaka bulunamadı (eski backend)" });
    expect(stil(e2, "kabin-kalibrasyonu-plaka-yok").color).toBe(colors.danger);
  });
});
