// Author: mertaygn, cglrgrkn
/**
 * UX-039 + UX-082 (istem 136B G5b-3a, B1 AZ; mercek B): kalibrasyon kartında aynı anda "işaretler denetlenmedi — bas", "konum cetvelle
 * yapılmış kalibrasyondan", "Kalibrasyon ESKİ … 1–2 cm sapabilir" ve "Kamera oynamış — kendiliğinden yenilendi" yazıyordu; sistem hazırken
 * eski denetim sonucu ve geçmiş günlük ekrandaydı. SÖZLEŞME: TEK durum satırı (öncelik: eski kalibrasyon → işaret durumu); kaynak (elle)
 * ve son oynama (geçmiş) "Gelişmiş" katında. Doğruluk GEVŞEMEZ: KA KP11 — son denetim geçersizken yeşil DEĞİL, sarı "son geçerli konum".
 * Y556: kartın üst bölümü 4 satırdan 1 satıra; tık artmadı (ayrıntı isteyen 1 tık "Gelişmiş").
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
import { colors } from "@/theme/tokens";

const yakin = () => new Date(Date.now() - 2 * 3600 * 1000).toISOString().slice(0, 19);
const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
const SATIRLAR = ["isaret-durum", "eski", "elle-kaynak", "oynadi"];

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset().mockResolvedValue(null);
});

async function ciz(durum: unknown) {
  mockGet.mockResolvedValue(durum);
  const u = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return u;
}
const gorunenSatirlar = (u: ReturnType<typeof render>) => SATIRLAR.filter((id) => u.queryByTestId(`kabin-kalibrasyonu-${id}`));

it("KRİTİK UX-039: eski + elle kaynak + yakın oynama + denetlenmemiş işaret → üstte TEK satır (eski kalibrasyon uyarısı)", async () => {
  const u = await ciz({ var: true, gecerli: true, kaynak: "elle", tarih: "2026-11-13T14:45:00", eski: true, eskiTarih: "2026-11-13T14:45:00",
    isaret: { ...ISARET, gorunen: null, toplam: null, sonOynama: { tarih: yakin(), fark_mm: 34.9 } } });
  expect(gorunenSatirlar(u)).toEqual(["eski"]);
  expect(String(u.queryByTestId("kabin-kalibrasyonu-eski")?.props.children)).toMatch(/1–2 cm/);
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kalibrasyonu-gelismis-ac")); });
  expect(gorunenSatirlar(u)).toEqual(["eski", "elle-kaynak", "oynadi"]);
});

it("UX-082: sistem hazır (9 / 9) ama dün kamera oynamış → üstte yalnız yeşil 'konum hazır'; oynama geçmişi Gelişmiş'te", async () => {
  const u = await ciz({ var: true, gecerli: true, kaynak: "isaret", isaret: { ...ISARET, sonOynama: { tarih: yakin(), fark_mm: 34.9 } } });
  expect(gorunenSatirlar(u)).toEqual(["isaret-durum"]);
  const satir = u.getByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(satir.props.children).toBe("Kabin işaretleri: 9 / 9 görünüyor · konum hazır");
  expect(StyleSheet.flatten(satir.props.style).color).toBe(colors.success);
});

it("KRİTİK KARŞIT (KA KP11 AYNEN): son denetim geçersiz → tek satır SARI 'son geçerli konum', yeşil DEĞİL", async () => {
  const u = await ciz({ var: true, gecerli: true, kaynak: "isaret", isaret: { ...ISARET, gecerli: false, gorunen: 5, eylem: "Yeterli işaret görülmedi." } });
  expect(gorunenSatirlar(u)).toEqual(["isaret-durum"]);
  const satir = u.getByTestId("kabin-kalibrasyonu-isaret-durum");
  expect(String(satir.props.children)).toMatch(/Son geçerli konum kullanılıyor/);
  expect(StyleSheet.flatten(satir.props.style).color).not.toBe(colors.success);
});

it("KARŞIT UX-039: kalibrasyon geçersizken eski uyarısı çıkmaz — işaret durumu (hazır değil) kalır", async () => {
  const u = await ciz({ var: true, gecerli: false, eski: true, isaret: { ...ISARET, gecerli: false } });
  expect(gorunenSatirlar(u)).toEqual(["isaret-durum"]);
});
