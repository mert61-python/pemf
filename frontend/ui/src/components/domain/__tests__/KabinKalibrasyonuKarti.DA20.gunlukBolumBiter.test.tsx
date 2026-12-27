// Author: mertaygn, cglrgrkn
/**
 * DA-20 (G5b3c-DG-2 / PUI-5, G5b3a-PUI-06): günlük kart "tek durum satırı + yalnız engel varsa tek düğme"dir. ÖNCE: karttan başlatılan
 * başarılı işaret denetiminin / Doğrula'nın bölümü SÜRESİZ kalıyordu (15 sn sonra "⚠ ESKİ görüntü … basın", üstte "hazır" yazarken).
 * SÖZLEŞME: engel kalktıysa işaret bölümü karesi tazeyken, Doğrula bölümü `DOGRULAMA_SONUCU_MS` boyunca durur, sonra kalkar; engel
 * sürüyorsa kalır. Kilitli (katlı) kart olmayan "aşağıda, Örnek ayarları"na göndermez.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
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
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => false,
}));

import { DOGRULAMA_SONUCU_MS, ISARET_KARE_TAZE_MS, KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2026-12-23T18:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const SON_GECERSIZ = { ...HAZIR, isaret: { ...ISARET, gecerli: false, gorunen: 7, eylem: "Sağ halka örtülü — üstündekini kaldırın." , zaman: "2026-12-23T18:10:00" } };
const ESKI = { ...HAZIR, eski: true, eskiTarih: "2026-12-23T17:00:00" };
const KARE = { kareKimligi: "k1", genislik: 1280, yukseklik: 720, image_base64: "QUJD", plaka: { bulundu: true, kuyuSayisi: 24, kareSayisi: 1, metin: null } };

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset();
  mockPost.mockReset();
});

afterEach(async () => {
  await act(async () => { await i18n.changeLanguage("tr"); });
  jest.useRealTimers();
});
const gecsin = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

async function kart(d: unknown) {
  mockGet.mockResolvedValue(d);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}

const isaretDugmesi = (e: ReturnType<typeof render>) => e.queryByTestId("kabin-kalibrasyonu-isaret-denetle");
const denetle = async (e: ReturnType<typeof render>) => { await act(async () => { fireEvent.press(isaretDugmesi(e)!); }); };
const yanit = (ek: Record<string, unknown> = {}) => ({ isaret: { gecerli: true, yazildi: true, eylem: null }, image_base64: "QUJD", kareBoyutu: [1280, 720], durum: HAZIR, ...ek });

it("KRİTİK: karttan başlatılan denetim BAŞARILI → sonuç taze iken kartta, eskiyince bölüm kalkar ('ESKİ görüntü' uyarısı hiç çıkmaz)", async () => {
  const e = await kart(SON_GECERSIZ);
  mockPost.mockResolvedValue(yanit());
  mockGet.mockResolvedValue(HAZIR);
  await denetle(e);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).not.toBeNull();
  await gecsin(ISARET_KARE_TAZE_MS - 1000);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).not.toBeNull();
  await gecsin(2000);
  expect(isaretDugmesi(e)).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).toBeNull();
  expect(JSON.stringify(e.toJSON())).not.toContain("ESKİ");
});

it("KRİTİK (sıra): bölüm kalktıktan SONRA yeni denetim geçersiz gelirse düğme geri gelir, eski kare 'eski' diye işaretli", async () => {
  const e = await kart(SON_GECERSIZ);
  mockPost.mockResolvedValue(yanit());
  mockGet.mockResolvedValue(HAZIR);
  await denetle(e);
  await gecsin(ISARET_KARE_TAZE_MS + 1000);
  expect(isaretDugmesi(e)).toBeNull();
  mockGet.mockResolvedValue(SON_GECERSIZ);
  await gecsin(6000);
  expect(isaretDugmesi(e)).not.toBeNull();
  expect(JSON.stringify(e.toJSON())).toContain("ESKİ");
});

it("KARŞIT: denetim BAŞARISIZ (engel sürüyor) → düğme ve kare kalır", async () => {
  const e = await kart(SON_GECERSIZ);
  mockPost.mockResolvedValue(yanit({ isaret: { gecerli: false, yazildi: false, eylem: "x" }, durum: SON_GECERSIZ }));
  await denetle(e);
  await gecsin(ISARET_KARE_TAZE_MS + 1000);
  expect(isaretDugmesi(e)).not.toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-kare")).not.toBeNull();
});

it("denetim sürerken (yanıt gelmeden engel kalksa da) bölüm kalır; karesiz başarıda hemen kalkar, ileti kartta", async () => {
  const e = await kart(SON_GECERSIZ);
  let coz!: (v: unknown) => void;
  mockPost.mockImplementation(() => new Promise((r) => { coz = r; }));
  mockGet.mockResolvedValue(HAZIR);
  await denetle(e);
  await gecsin(6000);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-araniyor")).not.toBeNull();
  await act(async () => { coz(yanit({ image_base64: null, kareBoyutu: null })); });
  expect(isaretDugmesi(e)).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-mesaj")).not.toBeNull();
});

async function dogrula(gecti: boolean, sonra: unknown) {
  const e = await kart(ESKI);
  mockPost.mockImplementation(async (yol: string) =>
    yol === "/ai/pro/kalibrasyon/kare" ? KARE : { farkCm: [0.4, null, null, null], merkezFarkCm: gecti ? 0.4 : 3, gecti, esikCm: 2 });
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula-baslat")); });
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-sol-0"), "10");
  fireEvent.changeText(e.getByTestId("kabin-kalibrasyonu-on-0"), "12");
  mockGet.mockResolvedValue(sonra);
  await act(async () => { fireEvent.press(e.getByTestId("kabin-kalibrasyonu-dogrula")); });
  await gecsin(0);
  return e;
}
const sonuc = (e: ReturnType<typeof render>) => e.queryByTestId("kabin-kalibrasyonu-dogrulama-sonuc");

it("KRİTİK: Doğrula GEÇTİ → sonuç bir dakika kartta, sonra bölüm kalkar; Servis'te sonuç durur", async () => {
  const e = await dogrula(true, HAZIR);
  expect(sonuc(e)).not.toBeNull();
  await gecsin(DOGRULAMA_SONUCU_MS - 1000);
  expect(sonuc(e)).not.toBeNull();
  await gecsin(2000);
  expect(sonuc(e)).toBeNull();
  expect(e.queryByTestId("kabin-kalibrasyonu-dogrula-baslat")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(sonuc(e)).not.toBeNull();
});

it("KARŞIT: Doğrula KALDI ama eskilik başka yoldan kalktı → bölüm kendiliğinden kalkmaz (kullanıcı sonucu okuyup yeniden ölçebilir)", async () => {
  const e = await dogrula(false, HAZIR);
  await gecsin(DOGRULAMA_SONUCU_MS + 1000);
  expect(sonuc(e)).not.toBeNull();
});

it("KARŞIT: Doğrula KALDI (kalibrasyon hâlâ eski) → bölüm kalır", async () => {
  const e = await dogrula(false, ESKI);
  await gecsin(DOGRULAMA_SONUCU_MS + 1000);
  expect(sonuc(e)).not.toBeNull();
});

it("KARŞIT (geç gelen veri): Doğrula geçti ama sunucu durumu eskiliği SONRA kaldırdı → süre o andan sayılır", async () => {
  const e = await dogrula(true, ESKI);
  await gecsin(DOGRULAMA_SONUCU_MS + 1000);
  expect(sonuc(e)).not.toBeNull();
  mockGet.mockResolvedValue(HAZIR);
  await gecsin(6000);
  expect(sonuc(e)).not.toBeNull();
  await gecsin(DOGRULAMA_SONUCU_MS + 1000);
  expect(sonuc(e)).toBeNull();
});

it.each([
  ["tr", "Hazırlığı durdurun, sonra bu kartta Örnek ayarları'ndan girin.", "aşağıda"],
  ["en", "Stop the preparation, then enter it under Sample settings on this card.", "below"],
])("PUI-06 (%s): kilitli (katlı) kart olmayan bölüme göndermez, ne yapılacağını söyler", async (dil, metin, yanlis) => {
  mockGet.mockResolvedValue({ ...HAZIR, fantom: { kalinlikCm: null } });
  const e = render(<KabinKalibrasyonuKarti model="fantom" kilitli />);
  await act(async () => { await i18n.changeLanguage(dil); });
  const yazi = String(e.getByTestId("kabin-kalibrasyonu-fantom-eksik").props.children);
  expect(yazi).toContain(metin);
  expect(yazi).not.toContain(yanlis);
  e.rerender(<KabinKalibrasyonuKarti model="fantom" />);
  await act(async () => {});
  expect(String(e.getByTestId("kabin-kalibrasyonu-fantom-eksik").props.children)).toContain(yanlis); // açık kartta bölüm gerçekten aşağıda
});
