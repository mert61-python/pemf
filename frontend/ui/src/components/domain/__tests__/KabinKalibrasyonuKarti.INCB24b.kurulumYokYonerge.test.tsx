// Author: mertaygn, cglrgrkn
/**
 * INC-B-24 (b) (erken inceleme B:G5b-3b DG-2 · PUI-4 · B-G5b-3b-3, Y660 — ORTA). ÖLÇÜLEN (yayin a1a74916): kabin hiç kurulmamışken
 * (sunucu `{ var: false }`) ya da kalibrasyon bozukken günlük kart TEK düğme "Kabini hazırla" gösteriyor (f1cfddec), ama aynı kartın durum
 * satırı `ai.kalibrasyon.isaret.durumBilinmiyor` "… 'İşaretleri denetle'ye basın" diyordu — o düğme günlük kartta YOK (sihirbazın 2.
 * adımında / Serviste). Birbirini yalanlayan iki yönerge.
 * SÖZLEŞME: kabin kurulmamışken (geçerli değil, işaret sayımı yok) günlük kartta "henüz denetlenmedi" satırı ÇİZİLMEZ (kurulum satırı +
 * "Kabini hazırla" tek yönerge); günlük kartta "İşaretleri denetle" adı HİÇ geçmez. Sunucunun SAYILI durumu (n / N + eylem) AYNEN. Sihirbazın işaret adımında (düğmenin olduğu yerde) durum satırı AYNEN. KARŞIT: kabin hazır,
 * işaretler henüz denetlenmemiş → durum satırı + günlük "İşaretleri denetle" AYNEN. Panelin `ai.pro.kalibrasyonYok` iletisi kapıda
 * (`frontend/ui/tests/test_INCB24_arayuz_yonergeleri_kartla_ayni.py`).
 */
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(async () => null),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => false,
}));

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };
const BOZUK = {
  var: true,
  gecerli: false,
  kaynak: "isaret",
  hataMetni: "Kalibrasyon bozuk",
  isaret: { gecerli: false, neden: "yetersiz", eylem: "Yeterli işaret görülmedi — üstlerindekini kaldırıp 'İşaretleri denetle'ye basın.", gorunen: 3, toplam: 9 },
};
const BOZUK_OZETSIZ = { ...BOZUK, isaret: null };
const DENETLENMEDI = { var: true, gecerli: true, kaynak: "elle", tarih: "2026-12-23T18:00:00", isaret: null, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };

beforeEach(() => mockGet.mockReset());
afterEach(async () => {
  await act(async () => {
    await i18n.changeLanguage("tr");
  });
});

async function kart(d: unknown) {
  mockGet.mockResolvedValue(d);
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}
const gunlukMetin = (e: ReturnType<typeof render>) => JSON.stringify(e.toJSON());

it.each([
  ["kurulmamış (var:false)", YOK],
  ["geçersiz, işaret özeti yok (var:true, gecerli:false)", BOZUK_OZETSIZ],
])("KRİTİK INC-B-24 (b): %s kabinde günlük kart 'İşaretleri denetle'yi ANMAZ — tek yönerge 'Kabini hazırla'", async (_ad, d) => {
  for (const dil of ["tr", "en"]) {
    await act(async () => {
      await i18n.changeLanguage(dil);
    });
    const e = await kart(d);
    const denetle = i18n.t("ai.kalibrasyon.isaret.denetle");
    expect(e.getByTestId("kabin-kurulum-gerekli")).toBeTruthy();
    expect(within(e.getByTestId("kabin-kurulum-ac")).getByText(i18n.t("ai.kalibrasyon.kurulum.ac"))).toBeTruthy();
    expect(e.queryByTestId("kabin-kalibrasyonu-isaret-durum")).toBeNull();
    expect(gunlukMetin(e)).not.toContain(denetle);
    e.unmount();
  }
});

it("KARŞIT INC-B-24 (b): geçersiz kalibrasyonda sunucunun SAYILI durumu (n / N + eylem) günlük kartta AYNEN", async () => {
  // sunucu eyleminin kendisi 'İşaretleri denetle' derse (B-G5b-3b-05 bileşik ileti) — sunucu metni, ayrı iş (rapor: kuyruk)
  const e = await kart(BOZUK);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-durum")).not.toBeNull();
});

it("INC-B-24 (b): sihirbazın 'Kabin işaretleri' adımında (düğmenin olduğu yer) işaret durumu AYNEN", async () => {
  const e = await kart(YOK);
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  fireEvent.press(e.getByTestId("kabin-kurulum-ileri"));
  const adim = e.getByTestId("kabin-kurulum-adim-isaret");
  expect(within(adim).getByTestId("kabin-kurulum-durum").props.children).toBe(i18n.t("ai.kalibrasyon.isaret.durumBilinmiyor"));
  expect(within(adim).getByTestId("kabin-kalibrasyonu-isaret-denetle")).toBeTruthy();
});

it("KARŞIT INC-B-24 (b): kabin hazır, işaretler henüz denetlenmemiş → durum satırı + günlük 'İşaretleri denetle' AYNEN", async () => {
  const e = await kart(DENETLENMEDI);
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-durum")?.props.children).toBe(i18n.t("ai.kalibrasyon.isaret.durumBilinmiyor"));
  expect(e.queryByTestId("kabin-kalibrasyonu-isaret-denetle")).not.toBeNull();
  expect(e.queryByTestId("kabin-kurulum-gerekli")).toBeNull();
});
