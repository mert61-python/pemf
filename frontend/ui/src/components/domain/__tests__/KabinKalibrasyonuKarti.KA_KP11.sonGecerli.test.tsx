/**
 * KA KP11 (istem 112 · Y476) — SON İŞARET DENETİMİ GEÇERSİZKEN SARI UYARI (0 / 9 dahil).
 * KÖK NEDEN: dosyada son iyi poz varken (`durum.gecerli`) son denetimde 0 / 9 görünse bile yeşil "konum hazır" deniyordu.
 * SÖZLEŞME: durum geçerli + son denetim geçersiz → SARI "Kabin işaretleri: n / N görünüyor — <sunucunun neden metni> Son geçerli konum
 * kullanılıyor." (kalite kaldıysa neden = sunucunun `ai.kalite.*` metni); son denetim geçerliyse yeşil "konum hazır" (değişmez); konum yoksa
 * kırmızı "hazır değil" (değişmez). testID `kabin-kalibrasyonu-isaret-durum` aynen. TR + EN. Sahte yalnız ağ sınırında.
 */
import { act, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";
import { StyleSheet, type StyleProp, type TextStyle } from "react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";
import { EN, TR } from "@/i18n/__tests__/kaynakMetni";
import { colors } from "@/theme/tokens";

const doldur = (m: string, p: Record<string, string | number>) => Object.entries(p).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(String(v)), m);

const PARLAK_TR = "Görüntü çok parlak (patlama / yansıma) — oda ışığını azaltın ya da plakayı yansımadan uzaklaştırın.";
const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 8, toplam: 9, rmsPx: 5.1, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-03T22:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const SON_GECERSIZ = { ...HAZIR, isaret: { ...ISARET, gecerli: false, gorunen: 0, neden: "kalite", kalite: "parlak", eylem: PARLAK_TR } };

const renk = (el: { props: { style: unknown } }) => StyleSheet.flatten(el.props.style as StyleProp<TextStyle>)?.color;

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

it("KRİTİK KP11: durum geçerli + son denetim 0 / 9 'çok parlak' → SARI 'son geçerli konum', yeşil 'konum hazır' YOK", async () => {
  mockGet.mockResolvedValue(SON_GECERSIZ);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() => expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toContain("çok parlak"));
  const el = e.getByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(el.props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.durumSonGecerli"], { n: 0, toplam: 9, neden: PARLAK_TR }));
  expect(el.props.children).toContain("Son geçerli konum kullanılıyor");
  expect(el.props.children).not.toBe(doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 0, toplam: 9 }));
  expect(renk(el)).toBe(colors.warning);
});

it("KARŞIT KP11: son denetim GEÇERLİ → yeşil 'konum hazır' (değişmez); konum YOK → kırmızı 'hazır değil' (değişmez)", async () => {
  mockGet.mockResolvedValueOnce(HAZIR);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(doldur(TR["ai.kalibrasyon.isaret.durumHazir"], { n: 8, toplam: 9 })),
  );
  expect(renk(e.getByTestId("kabin-kalibrasyonu-isaret-durum"))).toBe(colors.success);
  e.unmount();
  mockGet.mockResolvedValueOnce({ ...SON_GECERSIZ, var: false, gecerli: false, kaynak: null, hataMetni: "SUNUCU: yok" });
  const e2 = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e2.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(
      doldur(TR["ai.kalibrasyon.isaret.durumHazirDegil"], { n: 0, toplam: 9, eylem: PARLAK_TR }),
    ),
  );
  expect(renk(e2.getByTestId("kabin-kalibrasyonu-isaret-durum"))).toBe(colors.danger);
});

it("KP11 EN: sarı metin İngilizce kalıpla (neden sunucunun istek dilindeki metni)", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  mockGet.mockResolvedValue({ ...SON_GECERSIZ, isaret: { ...SON_GECERSIZ.isaret, eylem: "SERVER: too bright" } });
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await waitFor(() =>
    expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toBe(
      doldur(EN["ai.kalibrasyon.isaret.durumSonGecerli"], { n: 0, toplam: 9, neden: "SERVER: too bright" }),
    ),
  );
  expect(e.getByTestId("kabin-kalibrasyonu-isaret-durum").props.children).toContain("The last valid position is used.");
});
