/**
 * R4-B.2 (istem 120 R2 · 2.4.1 R4 mercek B): Doğrula karesinde kabin işaret pozu beklenmeyen hatayla hesaplanamazsa sunucu kareyi YİNE
 * döndürür (`isaret.neden = "hata"` + eylem metni; plaka son kayıtlı konumla işlenir). SÖZLEŞME: kart bu durumu Doğrula panelinde SARI not
 * olarak gösterir (eylem: "İşaretleri denetle"; sürerse yeniden başlat); öteki işaret nedenleri (yetersiz, aday …) burada GÖSTERİLMEZ (üst
 * durum satırı söyler — tekrar yok). Metin sunucunun GERÇEK kataloğundan.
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

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

/** UX-094 / UX-095 (G5b-3b): kabin HAZIRKEN "İşaretleri denetle" / "Doğrula" günlük kartta değil "Kabin servisi"nde — günlükte yoksa servisi açar. */
const servisteBul = (e: { queryByTestId: (id: string) => unknown; getByTestId: (id: string) => any }, id: string) => {
  if (!e.queryByTestId(id)) fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  return e.getByTestId(id);
};
import { colors } from "@/theme/tokens";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUNUCU_TR = require("../../../../../../backend/server/src/pemf_backend/i18n/tr.json");
const HATA: string = SUNUCU_TR.ai.kalibrasyon.isaret.neden.hata;

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 4.1, zaman: "2026-12-18T10:00:00+0300", sonOynama: null };
const DURUM = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-18T09:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const KARE = { kareKimligi: "k1", genislik: 1280, yukseklik: 720, image_base64: "QUJD" };
const PLAKA = { bulundu: true, kuyuSayisi: 24, kareSayisi: 4, kosePx: [], neden: null, olcu: null, metin: null };

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(DURUM);
  mockPost.mockReset();
});

async function dogrulaKaresi(isaret: object) {
  mockPost.mockResolvedValue({ ...KARE, isaret, plaka: PLAKA });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  { const d = servisteBul(e, "kabin-kalibrasyonu-dogrula-baslat"); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
  return e;
}

it("KRİTİK: işaret pozu hatası Doğrula panelinde SARI eylem notu (plaka bulunduğunda da)", async () => {
  const e = await dogrulaKaresi({ gecerli: false, neden: "hata", eylem: HATA, yazildi: false });
  const not = e.getByTestId("kabin-kalibrasyonu-isaret-hata");
  expect(not.props.children).toBe(HATA);
  expect((StyleSheet.flatten(not.props.style) as { color?: string }).color).toBe(colors.warning);
  expect(e.getByTestId("kabin-kalibrasyonu-kare")).toBeTruthy();
});

it.each([
  ["yetersiz", { gecerli: false, neden: "yetersiz", eylem: "x", yazildi: false }],
  ["geçerli", { gecerli: true, neden: null, eylem: null, yazildi: false }],
  ["eylemsiz hata", { gecerli: false, neden: "hata", eylem: null, yazildi: false }],
])("KARŞIT (%s): not GÖSTERİLMEZ", async (_ad, isaret) => {
  const e = await dogrulaKaresi(isaret);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-hata")).toBeNull();
});

it("KARŞIT: eski sunucu (yanıtta isaret yok) — not yok, kart çalışır", async () => {
  mockPost.mockResolvedValue({ ...KARE, plaka: PLAKA });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  { const d = servisteBul(e, "kabin-kalibrasyonu-dogrula-baslat"); await act(async () => { fireEvent.press(d); }); } // servis act DIŞINDA açılır
  await act(async () => {});
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-hata")).toBeNull();
  expect(e.getByTestId("kabin-kalibrasyonu-kare")).toBeTruthy();
});
