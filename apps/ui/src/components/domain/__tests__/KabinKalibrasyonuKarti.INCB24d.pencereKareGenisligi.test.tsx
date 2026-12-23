// Author: mertaygn, cglrgrkn
/**
 * INC-B-24 (d) (erken inceleme B:G5b-3b PUI-2 · B-G5b-3b-01, Y660 — ORTA). ÖLÇÜLEN (yayin a1a74916): Servis penceresine ve kurulum sihirbazına
 * taşınan kareler (işaretli kare, kalibrasyon / Doğrula karesi) hâlâ ARKADAKİ günlük kartın ölçülen genişliğiyle boyutlanıyordu
 * (`min(kart, 960)`); pencere en çok rs(640) ve `overflow: hidden` → masaüstünde (kart ~1000 px) kare 960 px çizilip sağ ~300 px'i
 * kırpılıyordu (sağ halka / klipsler, 2-3 numaralı köşeler görünmüyordu).
 * SÖZLEŞME: pencere içindeki kare PENCERE içeriğinin ölçülen genişliğiyle boyutlanır (≤ pencere); günlük karttaki kare kart genişliğiyle AYNEN.
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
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
const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };
const KARE = {
  kareKimligi: "k1",
  genislik: 1280,
  yukseklik: 720,
  image_base64: "QUJD",
  plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 1, metin: null },
};
const KART_GENISLIK = 1100;
const PENCERE_GENISLIK = 600;

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(HAZIR);
  mockPost.mockReset().mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/kalibrasyon/isaret")
      return { isaret: { gecerli: true, yazildi: false, eylem: null }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: HAZIR };
    if (yol === "/ai/pro/kalibrasyon/kare") return KARE;
    return null;
  });
});

const genislikOf = (el: { props: { style: unknown } }) => (StyleSheet.flatten(el.props.style as never) as { width: number }).width;
// `persist`: ölçü olayı bileşende işlenmezse üstteki KeyboardAvoidingView'a kabarır (önce-KIRMIZI çökme değil ASSERT olsun)
const olc = (el: unknown, width: number) =>
  fireEvent(el as never, "layout", { persist: () => {}, nativeEvent: { layout: { x: 0, y: 0, width, height: 400 } } });

async function kart(d: unknown = HAZIR) {
  mockGet.mockResolvedValue(d);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  olc(e.getByTestId("kabin-kalibrasyonu"), KART_GENISLIK); // masaüstü: kart geniş
  return e;
}

it("KRİTİK INC-B-24 (d): Servis'teki İŞARETLİ kare pencere genişliğinde (arkadaki kartın 960 px'i değil) — kırpılmaz", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  const pencere = within(e.getByTestId("kabin-servisi"));
  olc(pencere.getByTestId("kabin-kalibrasyonu-gelismis"), PENCERE_GENISLIK);
  await act(async () => {
    fireEvent.press(pencere.getByTestId("kabin-kalibrasyonu-isaret-denetle"));
  });
  const w = genislikOf(pencere.getByTestId("kabin-kalibrasyonu-isaret-kare"));
  expect(w).toBeLessThanOrEqual(PENCERE_GENISLIK);
  expect(w).toBeGreaterThan(PENCERE_GENISLIK - 40);
});

it("KRİTİK INC-B-24 (d): Servis'teki Doğrula KARESİ pencere genişliğinde", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  const pencere = within(e.getByTestId("kabin-servisi"));
  olc(pencere.getByTestId("kabin-kalibrasyonu-gelismis"), PENCERE_GENISLIK);
  await act(async () => {
    fireEvent.press(pencere.getByTestId("kabin-kalibrasyonu-dogrula-baslat"));
  });
  const w = genislikOf(pencere.getByTestId("kabin-kalibrasyonu-kare"));
  expect(w).toBeLessThanOrEqual(PENCERE_GENISLIK);
  expect(w).toBeGreaterThan(PENCERE_GENISLIK - 40); // ölçü gerçekten okundu (320 px yedeği değil)
});

it("KRİTİK INC-B-24 (d): kurulum sihirbazının işaret adımındaki kare sihirbaz genişliğinde", async () => {
  const e = await kart(YOK);
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  const govde = e.queryByTestId("kabin-kurulum-isaret-govde");
  expect(govde).not.toBeNull();
  olc(govde, PENCERE_GENISLIK);
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle"));
  });
  const w = genislikOf(e.getByTestId("kabin-kalibrasyonu-isaret-kare"));
  expect(w).toBeLessThanOrEqual(PENCERE_GENISLIK);
  expect(w).toBeGreaterThan(PENCERE_GENISLIK - 40); // ölçü gerçekten okundu (320 px yedeği değil)
});

it("KARŞIT INC-B-24 (d): günlük karttaki işaretli kare KART genişliğiyle AYNEN (en çok 960)", async () => {
  const sonGecersiz = { ...HAZIR, isaret: { ...ISARET, gecerli: false, eylem: "Halka örtülü" } };
  mockPost.mockImplementation(async () => ({ isaret: { gecerli: false, yazildi: false, eylem: "Halka örtülü" }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: sonGecersiz }));
  const e = await kart(sonGecersiz);
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kalibrasyonu-isaret-denetle"));
  });
  expect(genislikOf(e.getByTestId("kabin-kalibrasyonu-isaret-kare"))).toBe(960);
});
