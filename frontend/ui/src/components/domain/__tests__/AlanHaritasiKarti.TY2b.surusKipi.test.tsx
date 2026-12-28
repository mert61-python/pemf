// Author: mertaygn, cglrgrkn
/**
 * TY2b (istem 85 · Y404) — canlı alan Kontrol ⚡ Sürüş Kipi'ni hesaba katar: tek yönlü sürülen bobin varken kalibrasyonda tek yönlü
 * duty eğrisi yok / bozuksa sunucu haritayı ÇİZMEZ (yanlış — çift yönlü — harita yerine) ve `tekYonluEgriYok` / `tekYonluEgriBozuk`
 * durumunu yollar. Kart bunu genel "birkaç saniye içinde yeniden denenecek" metnine DÜŞÜRMEZ: eylem söyleyen metin, iki dilde.
 * Beklenen metinler BURADA sabit (katalog değeri değişirse / anahtar silinirse kırmızı).
 */
import i18n from "i18next";

const mockCtx: { snapshot: Record<string, unknown>; alanHaritasi: unknown; alanAbone: jest.Mock } = {
  snapshot: {},
  alanHaritasi: null,
  alanAbone: jest.fn(),
};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { AlanHaritasiKarti } from "@/components/domain/AlanHaritasiKarti";

const METIN: Record<string, { tr: string; en: string }> = {
  tekYonluEgriYok: {
    tr: "Tek yönlü sürülen bobinler için kalibrasyonda tek yönlü duty eğrisi yok — harita çizilemez. Manuel sekmesinde \"Gelişmiş ▸\" altındaki ⚡ Sürüş Kipi'nde 'Hepsi Bipolar' seçin ya da tek yönlü eğriyi içeren kalibrasyonu 'Kabin kalibrasyonu › Servis › İçe aktar' ile yükleyin. Kabin kalibrasyonu kartı yalnız Araştırma profilinde, AI Pro sekmesinde Fantom Tümör ya da Petri Kuyu seçilince görünür.",
    en: "The calibration has no one-way duty curve for the coils driven one-way — the map cannot be drawn. On the Manual tab, open \"Advanced ▸\" and choose 'All Bipolar' in ⚡ Drive Mode, or load a calibration that includes the one-way curve with 'Cabin calibration › Service › Import'. The Cabin calibration card appears only in the Research profile, on the AI Pro tab, once Tumor Phantom or Well Plate is selected.",
  },
  tekYonluEgriBozuk: {
    tr: "Kalibrasyondaki tek yönlü duty eğrisi geçersiz — harita çizilemez. Manuel sekmesinde \"Gelişmiş ▸\" altındaki ⚡ Sürüş Kipi'nde 'Hepsi Bipolar' seçin ya da tek yönlü eğriyi doğru içeren kalibrasyonu 'Kabin kalibrasyonu › Servis › İçe aktar' ile yeniden yükleyin. Kabin kalibrasyonu kartı yalnız Araştırma profilinde, AI Pro sekmesinde Fantom Tümör ya da Petri Kuyu seçilince görünür.",
    en: "The one-way duty curve in the calibration is invalid — the map cannot be drawn. On the Manual tab, open \"Advanced ▸\" and choose 'All Bipolar' in ⚡ Drive Mode, or load a calibration that contains a valid one-way curve again with 'Cabin calibration › Service › Import'. The Cabin calibration card appears only in the Research profile, on the AI Pro tab, once Tumor Phantom or Well Plate is selected.",
  },
};

describe("TY2b AlanHaritasiKarti — tek yönlü eğri durumları", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("tr");
    mockCtx.snapshot = {};
    mockCtx.alanAbone = jest.fn();
  });
  afterAll(async () => {
    await i18n.changeLanguage("tr");
  });

  it.each(["tekYonluEgriYok", "tekYonluEgriBozuk"])("durum %s → eylem söyleyen metin, TR ve EN (genel 'hata' DEĞİL)", async (durum) => {
    mockCtx.alanHaritasi = { surum: 1, durum, zaman: 1, modelTahmini: true };
    const u = render(<AlanHaritasiKarti />);
    fireEvent(u.getByTestId("alan-haritasi-ac"), "valueChange", true);
    expect(u.getByTestId("alan-haritasi-durum").props.children).toBe(METIN[durum].tr);
    expect(u.getByTestId("alan-haritasi-model-tahmini")).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage("en");
    });
    expect(u.getByTestId("alan-haritasi-durum").props.children).toBe(METIN[durum].en);
  });
});
