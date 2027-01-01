/**
 * UX-094 · UX-095 · Kabin servisi · kurulum sihirbazı (istem 136B G5b-3b, B1 İDEAL; mercek B).
 * ÖLÇÜLEN (626d7ab2): elle (cetvelle) kalibrasyon ve "Kalibre etmeden devam et" (bir tıkla ~1–2 cm doğruluk kaybı) günlük AI Pro kartında
 * "Gelişmiş" altında bir tık uzaktaydı; kurulum işleri (işaret ayrıntısı, Doğrula, paket) günlük ekranla aynı ağırlıktaydı; kabin hiç
 * kurulmamışsa kart "Kalibrasyon yok" deyip kullanıcıyı elle kalibrasyona yolluyordu.
 * SÖZLEŞME: günlük kart = başlık + TEK durum satırı + yalnız ENGEL varsa onun TEK düğmesi (kurulum yok → "Kabini hazırla"; son denetim
 * geçersiz → "İşaretleri denetle"; kalibrasyon eski → "Doğrula") + Örnek ayarları. "Servis" → "Kabin servisi" penceresi: işaretler +
 * Doğrula + kamera / kaynak / oynama notları + "Kalibre etmeden devam et" (KARAR 3: taşındı, KALDIRILMADI — kendi satırında) + elle
 * kalibrasyon (katlı) + paket + "Kurulum sihirbazını aç". Kurulum sihirbazı 5 adım (kamera · işaretler · kör bölge · örnek altlığı · alan
 * kalibrasyonu), Geri / İleri / Bitir; Bitir durumu yeniden okur. Uçlar ve doğruluk kapıları AYNEN. Y556: günlük fantom / petri işinde
 * kartta 0 tık; kalibre etmeden devam 3 → 2 tık (Servis → Devam); elle kalibrasyon 3 → 3.
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();
let mockKameraBuMakinede = false;
jest.mock("@/components/domain/RunCondition", () => ({
  ...jest.requireActual("@/components/domain/RunCondition"),
  kabinKamerasiKullanilir: () => mockKameraBuMakinede,
}));
jest.mock("@/components/domain/CabinCameraCard", () => {
  const { Text } = require("react-native");
  return { CabinCameraCard: () => <Text testID="kamera-karti-sahte">kamera kartı</Text> };
});

import { CabinCalibrationCard } from "@/components/domain/CabinCalibrationCard";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2026-12-23T18:00:00", sonOynama: null, kalite: null };
const HAZIR = {
  var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0,
  kameraAdi: "FHD Camera", kameraVidPid: "VID_1&PID_2", gorusAlani: { on: 4, arka: 2.5, sol: 0, sag: 0 },
  fantom: { kalinlikCm: 3, tumorDerinligiCm: 1, boyCm: [10, 8] },
};
const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };

beforeEach(() => {
  mockKameraBuMakinede = false;
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/kalibrasyon/sahne-yenile") return { durum: { ...HAZIR, eski: true, eskiTarih: "2026-12-23T18:05:00" }, kaymaPx: 3 };
    if (yol === "/ai/pro/kalibrasyon/isaret")
      return { isaret: { gecerli: true, yazildi: true, eylem: null }, image_base64: null, kareBoyutu: null, durum: HAZIR };
    if (yol === "/ai/pro/kalibrasyon/taban") return { durum: { ...HAZIR, tabanYukseltmesiCm: 2 } };
    return null;
  });
});
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

async function kart(model: "petri" | "fantom" = "petri") {
  const e = render(<CabinCalibrationCard model={model} />);
  await act(async () => {});
  return e;
}
const servis = (e: ReturnType<typeof render>) => fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));

it("KRİTİK UX-095: 'Kalibre etmeden devam et' günlük kartta YOK; Kabin servisinde KENDİ satırında (elle katı açılmadan) ve aynı ucu çağırır", async () => {
  const e = await kart();
  for (const id of ["devam-et", "devam", "elle-ac", "baslat", "isaret-denetle", "dogrula-baslat", "paket"]) {
    expect(e.queryByTestId(`kabin-kalibrasyonu-${id}`)).toBeNull();
  }
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  servis(e);
  const pencere = e.getByTestId("kabin-servisi");
  expect(within(pencere).getByText("Kabin servisi")).toBeTruthy();
  expect(within(pencere).getByText("Kurulum yapan / teknik destek işleri — günlük deneyde gerekmez.")).toBeTruthy();
  expect(e.queryByTestId("kabin-kalibrasyonu-elle")).toBeNull(); // elle katı kapalı
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-devam-et")); });
  expect(mockPost.mock.calls.map((c) => c[0])).toEqual(["/ai/pro/kalibrasyon/sahne-yenile"]);
  // ileti açık pencerenin içinde (kartın altında değil) ve TEK
  expect(e.getAllByTestId("kabin-kalibrasyonu-mesaj")).toHaveLength(1);
  expect(within(pencere).getByTestId("kabin-kalibrasyonu-mesaj")).toBeTruthy();
  // ve kayan içeriğin dışında: düğme en üstteyken ileti pencerenin görünmeyen dibinde kalıyordu (YE-9)
  expect(within(e.getByTestId("kabin-servisi-govde")).queryByTestId("kabin-kalibrasyonu-mesaj")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  // kalibrasyon ESKİ (devam edildi) → günlük kartta uyarının çaresi Doğrula görünür; pencerede okunan ileti kartta yinelenmez (YT-17)
  expect(e.getByTestId("kabin-kalibrasyonu-eski")).toBeTruthy();
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).not.toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-mesaj")).toBeNull();
});

it("KRİTİK UX-094: elle (cetvelle) kalibrasyon Kabin servisinde katlı — açılınca Kalibre et (aynı kare ucu)", async () => {
  const e = await kart();
  expect(e.queryByTestId("kabin-kalibrasyonu-elle-ac")).toBeNull(); // günlük kartta yok
  servis(e);
  expect(e.queryByTestId("kabin-kalibrasyonu-baslat")).toBeNull();
  fireEvent.press(within(e.getByTestId("kabin-servisi")).getByTestId("kabin-kalibrasyonu-elle-ac"));
  expect(e.getByTestId("kabin-kalibrasyonu-elle")).toBeTruthy();
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-baslat")); });
  expect(mockPost.mock.calls.map((c) => c[0])).toEqual(["/ai/pro/kalibrasyon/kare"]);
});

it("KRİTİK kurulum: kabin hiç kurulmamışsa günlük kartta TEK düğme 'Kabini hazırla' → 5 adımlı sihirbaz; Bitir durumu yeniden okur", async () => {
  mockGet.mockResolvedValue(YOK);
  const e = await kart();
  expect(within(e.getByTestId("kabin-kurulum-gerekli")).getByText("Kabin hazır değil — kurulum tamamlanmadı.")).toBeTruthy();
  expect(e.queryByTestId("kabin-kalibrasyonu-numune-ac")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeNull(); // engel tek düğmeyle: kurulum
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.getByTestId("kabin-kurulum-adim-no").props.children).toBe("Kabin kurulumu · Adım 1 / 5");
  expect(e.getByTestId("kabin-kurulum-adim-kamera")).toBeTruthy();
  expect(e.getByTestId("kabin-kurulum-kamera-baska")).toBeTruthy(); // kabin kamerası bu makinede değil
  expect(e.getByTestId("kabin-kurulum-geri").props.accessibilityState.disabled).toBe(true);
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  // 2 · işaretler: denetle → kalibrasyon işaretlerden yazılır → durum satırı yeşil
  expect(e.getByTestId("kabin-kurulum-adim-isaret")).toBeTruthy();
  mockGet.mockResolvedValue(HAZIR);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle")); });
  expect(mockPost.mock.calls.map((c) => c[0])).toEqual(["/ai/pro/kalibrasyon/isaret"]);
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toBe("Kabin işaretleri: 9 / 9 görünüyor · konum hazır");
  expect(e.getByTestId("kabin-kalibrasyonu-mesaj")).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  // 3 · kör bölge: kalibrasyondan hesaplanan ön kör bölge
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toContain("~4,0 cm");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  // 4 · örnek altlığı: taban girişi (aynı uç)
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-taban-uzaklik"), "36");
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-taban-uygula")); });
  expect(mockPost.mock.calls.find((c) => c[0] === "/ai/pro/kalibrasyon/taban")?.[1]).toEqual({ lensUzaklikCm: 36 });
  fireEvent.press(e.getByTestId("kabin-kurulum-geri"));
  expect(e.getByTestId("kabin-kurulum-adim-korBolge")).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  // 5 · alan kalibrasyonu → Bitir
  expect(e.getByTestId("kabin-kurulum-adim-alan")).toBeTruthy();
  expect(e.queryByTestId("kabin-kurulum-ileri")).toBeNull();
  const okuma = mockGet.mock.calls.length;
  const saat = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 500); // «İleri»nin çift basış süresi geçti (2.4.5)
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kurulum-bitir")); });
  saat.mockRestore();
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
  expect(mockGet.mock.calls.length).toBeGreaterThan(okuma);
  expect(e.queryByTestId("kabin-kurulum-gerekli")).toBeNull();
});

it("kurulum: işaretler bulunmadan kör bölge 'işaretler bulununca hesaplanır', altlık 'önce işaretler'; kamera bu makinedeyse kamera kartı", async () => {
  // dosya var ama GEÇERSİZ (bozuk / reddedilmiş) kalibrasyon da kurulum ister; sunucu görüş alanı yollasa da geçersiz kalibrasyondan söylenmez
  mockGet.mockResolvedValue({ ...YOK, var: true, isaret: { ...ISARET, gecerli: false, gorunen: 2 }, gorusAlani: { on: 4, arka: 1, sol: 0, sag: 0 } });
  mockKameraBuMakinede = true;
  const e = await kart();
  expect(e.queryByTestId("kabin-kurulum-ac")).not.toBeNull(); // geçersiz kalibrasyon da "Kabini hazırla" ister
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.getByTestId("kamera-karti-sahte")).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(String(e.getByTestId("kabin-kurulum-durum").props.children)).toContain("2 / 9 görünüyor · konum hazır değil");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toBe("Kör bölge, kabin işaretleri bulununca hesaplanır.");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toBe("Önce kabin işaretleri bulunmalı (2. adım).");
  expect(e.queryByTestId("kabin-kalibrasyonu-taban-uzaklik")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-kurulum-kapat"));
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
});

it("kurulum: Servis'ten 'Kurulum sihirbazını aç' pencereyi kapatıp sihirbazı 1. adımdan açar; kurulmuş kabinde kör bölge yoksa 'bilinmiyor'", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, gorusAlani: null });
  const e = await kart("fantom");
  expect(e.queryByTestId("kabin-kurulum-gerekli")).toBeNull();
  servis(e);
  fireEvent.press(e.getByTestId("kabin-kurulum-yeniden"));
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  expect(e.getByTestId("kabin-kurulum-adim-no").props.children).toBe("Kabin kurulumu · Adım 1 / 5");
  expect(e.queryByTestId("kabin-kalibrasyonu-numune")).toBeNull(); // günlük kat sihirbaz açıkken çizilmez (aynı taban girişi bir yerde)
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toBe("Kabin işaretleri: 9 / 9 görünüyor · konum hazır");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.getByTestId("kabin-kurulum-durum").props.children).toBe("Kör bölge, kabin işaretleri bulununca hesaplanır.");
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  expect(e.queryByTestId("kabin-kurulum-durum")).toBeNull(); // altlık: kurulmuş kabinde engel yok
  expect(e.getByTestId("kabin-kalibrasyonu-taban-uzaklik")).toBeTruthy();
});

// INC-B-24 (e) (Y660): Servis AÇIKKEN bölüm pencerede (günlük karttaki kopya pencerenin altında kalıyordu) — her an TEK kopya.
it("KRİTİK engel → tek düğme: son işaret denetimi geçersizken (KP11 sarı) 'İşaretleri denetle' günlük kartta; Servis açıkken TEK kopya pencerede", async () => {
  mockGet.mockResolvedValue({ ...HAZIR, isaret: { ...ISARET, gecerli: false, gorunen: 4, eylem: "Halkaların üstündekini kaldırın." } });
  const e = await kart();
  expect(e.getAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
  servis(e);
  expect(e.getAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
  expect(within(e.getByTestId("kabin-servisi")).queryByTestId("kabin-kalibrasyonu-isaret-denetle")).not.toBeNull();
  // Doğrula engel değil → Serviste
  expect(within(e.getByTestId("kabin-servisi")).getByTestId("kabin-kalibrasyonu-dogrula-baslat")).toBeTruthy();
});

it("KARŞIT: kilitliyken (hazırlık / seans) kart yalnız durum satırı — Servis, Kabini hazırla YOK", async () => {
  mockGet.mockResolvedValue(YOK);
  const e = render(<CabinCalibrationCard model="petri" kilitli />);
  await act(async () => {});
  expect(e.queryByTestId("kabin-kalibrasyonu-gelismis-ac")).toBeNull();
  expect(e.queryByTestId("kabin-kurulum-ac")).toBeNull();
});

it("EN: Servis ve kurulum metinleri İngilizce", async () => {
  await act(async () => {
    await i18n.changeLanguage("en");
  });
  mockGet.mockResolvedValue(YOK);
  const e = await kart();
  expect(e.getByText("Service")).toBeTruthy();
  expect(e.getByText("The cabin is not ready — setup is not complete.")).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.getByTestId("kabin-kurulum-adim-no").props.children).toBe("Cabin setup · Step 1 / 5");
  expect(e.getByText("Done once · about 3 min")).toBeTruthy();
  expect(e.getByText("Next")).toBeTruthy();
  fireEvent.press(e.getByTestId("kabin-kurulum-kapat"));
  servis(e);
  expect(e.getByText("Cabin service")).toBeTruthy();
  expect(e.getByText("Open the setup wizard")).toBeTruthy();
});
