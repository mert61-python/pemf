// Author: mertaygn, cglrgrkn
/**
 * INC-B-24 (c) (erken inceleme B:G5b-3b DG-3 · PUI-5, Y660 — ORTA; proje kuralı GEÇ GELEN VERİ). ÖLÇÜLEN (yayin a1a74916): kurulum
 * sihirbazının "Kamera" adımı kabin kamerası kartının İKİNCİ bir örneğini açıyor; orada seçilen kamera AI Pro panelindeki özet karta
 * yansımıyordu — seçim yalnız açılışta / `sorun` gelince okunuyor, kilitliyken yoklama yalnız odak + bağlılığı tazeliyor → panel sekme
 * yeniden açılana dek bayat "Kabin kamerası seçilmedi" (ya da eski kameranın adı) gösteriyordu.
 * SÖZLEŞME: bir örnekte seçim değişince (sunucu kabul etti) aynı ekrandaki ÖBÜR örnekler seçimi sunucudan YENİDEN okur; seçimi yapan
 * örnek kendi yanıtını kullanır (fazladan okuma yok). Sıra testi: önce panel "seçilmedi" → sihirbazda seç → panel kalkar (seçili + bağlı).
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { View } from "react-native";

jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKamerasiKarti } from "@/components/domain/KabinKamerasiKarti";

const SECIM = { indeks: 1, kaynak: "ayar", kimlik: { ad: "FHD Camera", vidpid: "VID_1BCF&PID_28C4" } };
let sunucuSecili: typeof SECIM | null;

beforeEach(() => {
  sunucuSecili = null;
  mockGet.mockReset().mockImplementation(async () => ({ secili: sunucuSecili, bagli: sunucuSecili ? true : null, guncelIndeks: sunucuSecili ? 1 : null }));
  mockPost.mockReset().mockImplementation(async (yol: string, govde: { indeks?: number }) => {
    if (yol === "/settings/kabin-kamerasi/tara")
      return { kameralar: [{ indeks: 1, ad: "FHD Camera", vidpid: "VID_1BCF&PID_28C4", genislik: 1920, yukseklik: 1080, onizleme: null }], secili: sunucuSecili };
    if (yol === "/settings/kabin-kamerasi") {
      sunucuSecili = { ...SECIM, indeks: govde.indeks ?? 1 };
      return { secili: sunucuSecili, bagli: true, guncelIndeks: 1 };
    }
    return null;
  });
});

async function ciz() {
  const u = render(
    <>
      <View testID="panel">
        <KabinKamerasiKarti ozet />
      </View>
      <View testID="sihirbaz">
        <KabinKamerasiKarti />
      </View>
    </>,
  );
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return u;
}

it("KRİTİK INC-B-24 (c) (sıra): sihirbazdaki örnekte kamera seçilince paneldeki özet kart seçimi YENİDEN okur ve kalkar", async () => {
  const u = await ciz();
  expect(within(u.getByTestId("panel")).getByTestId("kabin-kamerasi-secilmedi")).toBeTruthy();
  const sihirbaz = within(u.getByTestId("sihirbaz"));
  await act(async () => { fireEvent.press(sihirbaz.getByTestId("kabin-kamerasi-tara")); });
  const okuma = mockGet.mock.calls.length;
  await act(async () => { fireEvent.press(sihirbaz.getByTestId("kabin-kamerasi-sec-1")); });
  await act(async () => { await Promise.resolve(); });
  // panel örneği sunucudan yeniden okudu (seçimi yapan örnek kendi yanıtını kullanır — tek ek okuma)
  expect(mockGet.mock.calls.length).toBe(okuma + 1);
  expect(within(u.getByTestId("panel")).queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
  expect(sihirbaz.getByTestId("kabin-kamerasi-secili")).toBeTruthy();
});

it("INC-B-24 (c): sunucu seçimi REDDEDERSE (yanıt yok) öbür örnek yeniden okumaz — bayat değil, değişen bir şey yok", async () => {
  const u = await ciz();
  const sihirbaz = within(u.getByTestId("sihirbaz"));
  await act(async () => { fireEvent.press(sihirbaz.getByTestId("kabin-kamerasi-tara")); });
  mockPost.mockImplementation(async () => null);
  const okuma = mockGet.mock.calls.length;
  await act(async () => { fireEvent.press(sihirbaz.getByTestId("kabin-kamerasi-sec-1")); });
  expect(mockGet.mock.calls.length).toBe(okuma);
  expect(within(u.getByTestId("panel")).getByTestId("kabin-kamerasi-secilmedi")).toBeTruthy();
});

it("INC-B-24 (c): sökülen örnek izleyiciden çıkar (sonraki seçim onu okutmaz)", async () => {
  const u = render(<KabinKamerasiKarti ozet />);
  await act(async () => { await Promise.resolve(); });
  u.unmount();
  const v = render(<KabinKamerasiKarti />);
  await act(async () => { await Promise.resolve(); });
  await act(async () => { fireEvent.press(v.getByTestId("kabin-kamerasi-tara")); });
  const okuma = mockGet.mock.calls.length;
  await act(async () => { fireEvent.press(v.getByTestId("kabin-kamerasi-sec-1")); });
  expect(mockGet.mock.calls.length).toBe(okuma);
});

// INC-B-32 VG-1 (Y675; R4a-10 — DÜŞÜK, GEÇ GELEN VERİ): tarama da sunucudaki seçimi / bağlılığı değiştirebilir (kamera takıldı, ayardaki
// kamera bulundu) → öbür örnekler yalnız `sec`te değil TARAMADAN SONRA da yeniden okur.
it("KRİTİK INC-B-32 VG-1 (sıra): sihirbazda 'Kameraları tara' seçili kamerayı BULUR → paneldeki özet kart yeniden okur ve kalkar", async () => {
  const u = await ciz();
  expect(within(u.getByTestId("panel")).getByTestId("kabin-kamerasi-secilmedi")).toBeTruthy();
  sunucuSecili = SECIM; // kamera sonradan takıldı: sunucu taramada ayardaki kamerayı buldu
  const okuma = mockGet.mock.calls.length;
  await act(async () => { fireEvent.press(within(u.getByTestId("sihirbaz")).getByTestId("kabin-kamerasi-tara")); });
  await act(async () => { await Promise.resolve(); });
  expect(mockGet.mock.calls.length).toBe(okuma + 1); // yalnız panel okudu (tarayan örnek kendi yanıtını kullanır)
  expect(within(u.getByTestId("panel")).queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
});

it("INC-B-32 VG-1: tarama yanıtsız (sunucu hatası) → öbür örnek yeniden OKUMAZ", async () => {
  const u = await ciz();
  mockPost.mockImplementation(async () => null);
  const okuma = mockGet.mock.calls.length;
  await act(async () => { fireEvent.press(within(u.getByTestId("sihirbaz")).getByTestId("kabin-kamerasi-tara")); });
  expect(mockGet.mock.calls.length).toBe(okuma);
});
