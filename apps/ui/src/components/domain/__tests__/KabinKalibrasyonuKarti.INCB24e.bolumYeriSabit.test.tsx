// Author: mertaygn, cglrgrkn
/**
 * INC-B-24 (e) (erken inceleme B:G5b-3b B-G5b-3b-2, Y660 — ORTA). ÖLÇÜLEN (yayin a1a74916): İşaret ve Doğrula bölümlerinin günlük kartta mı
 * Servis'te mi çizileceği o bölümdeki eylemin SONUCUYLA değişen duruma bağlıydı → (a) Servis'te "İşaretleri denetle" başarısız olunca
 * düğme + işaretli kare açık pencereden kaybolup pencerenin ALTINDAKİ karta geçiyordu (hangi işaretin görünmediği tam o anda kayboluyordu);
 * (b) günlük kartta Doğrula geçince sonuç satırı karttan kalkıp kapalı Servis'e geçiyordu.
 * SÖZLEŞME: Servis açıkken iki bölüm de pencerede (günlük kartta ikinci kopya yok); günlük kartta başlatılan eylemin bölümü sonucu
 * görünürken kartta KALIR (Servis açılınca pencereye geçer).
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => false,
}));

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2026-12-23T18:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const SON_GECERSIZ = { ...HAZIR, isaret: { ...ISARET, gecerli: false, gorunen: 7, eylem: "Sağ halka örtülü — üstündekini kaldırın." , zaman: "2026-12-23T18:10:00" } };
const ESKI = { ...HAZIR, eski: true, eskiTarih: "2026-12-23T17:00:00" };
const KARE = { kareKimligi: "k1", genislik: 1280, yukseklik: 720, image_base64: "QUJD", plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 1, metin: null } };

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});

async function kart(d: unknown) {
  mockGet.mockResolvedValue(d);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}

it("KRİTİK INC-B-24 (e)(a): Servis'te 'İşaretleri denetle' BAŞARISIZ → düğme ve işaretli kare pencerede KALIR, günlük kartta ikinci kopya yok", async () => {
  mockPost.mockResolvedValue({ isaret: { gecerli: false, yazildi: false, eylem: SON_GECERSIZ.isaret.eylem }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: SON_GECERSIZ });
  const e = await kart(HAZIR);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  await act(async () => {
    fireEvent.press(within(e.getByTestId("kabin-servisi")).getByTestId("kabin-kalibrasyonu-isaret-denetle"));
  });
  const pencere = within(e.getByTestId("kabin-servisi"));
  expect(pencere.queryByTestId("kabin-kalibrasyonu-isaret-kare")).not.toBeNull();
  expect(pencere.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).not.toBeNull();
  expect(e.getAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
  // pencere kapanınca engel günlük kartta (tek düğme) — Servis açılınca yeniden pencerede
  fireEvent.press(e.getByTestId("kabin-servisi-kapat"));
  expect(e.getAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
});

it("KRİTİK INC-B-24 (e)(b): günlük kartta başlatılan Doğrula GEÇİNCE sonuç satırı kartta KALIR (kapalı Servis'e taşınmaz)", async () => {
  const e = await kart(ESKI);
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).not.toBeNull();
  mockPost.mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/kalibrasyon/kare") return KARE;
    if (yol === "/ai/pro/kalibrasyon/dogrula") return { farkCm: [0.4, null, null, null], merkezFarkCm: 0.4, gecti: true, esikCm: 1 };
    return null;
  });
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula-baslat"));
  });
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-0"), "10");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-on-0"), "12");
  mockGet.mockResolvedValue(HAZIR); // doğrulama eskiliği kaldırdı (OTB T-0)
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula"));
  });
  await act(async () => {});
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrulama-sonuc")).not.toBeNull();
});

it("INC-B-24 (e): Servis AÇILINCA günlük kartta başlatılmış bölüm pencereye geçer (iki yerde birden yok)", async () => {
  mockPost.mockResolvedValue({ isaret: { gecerli: false, yazildi: false, eylem: SON_GECERSIZ.isaret.eylem }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: SON_GECERSIZ });
  const e = await kart(SON_GECERSIZ);
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle")); // günlük kartta (engel)
  });
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.getAllByTestId("kabin-kalibrasyonu-isaret-denetle")).toHaveLength(1);
  expect(within(e.getByTestId("kabin-servisi")).queryByTestId("kabin-kalibrasyonu-isaret-denetle")).not.toBeNull();
});

it("INC-B-24 (e): günlük kartta başlatılan 'İşaretleri denetle' BAŞARILI olunca (engel kalktı) işaretli kare ve sonuç kartta KALIR", async () => {
  mockPost.mockResolvedValue({ isaret: { gecerli: true, yazildi: true, eylem: null }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: HAZIR });
  const e = await kart(SON_GECERSIZ);
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle"));
  });
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).not.toBeNull();
});
