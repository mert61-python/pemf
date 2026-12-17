// Author: mertaygn, cglrgrkn
/**
 * TE-8 · Y529-3 (tezgâh 15-12: aynı eşleştirme kodu 8 dk sonra ikinci istemciyi de eşleştirdi). 2.4.2: kod her başarılı eşleşmede
 * TÜKETİLİR, yenisi üretilir. GEÇ GELEN VERİ: kod cihaz ekranı AÇIKKEN (telefon kodu girince) değişir → "Eşleşmiş cihazlar" kartı
 * her yoklamada sunucunun güncel kodunu Ayarlar'a iletir (`onKodYenilendi`), ekran eski kodu göstermeye devam etmez. Eski backend
 * `kod` göndermez → çağrı YOK. Zamanlayıcı / geri çağırma silinince KIRMIZI.
 */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(),
  platformConfirm: jest.fn(),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));

import React from "react";
import { act, render } from "@testing-library/react-native";

import { EslesmisCihazlarKarti, LISTE_YENILEME_MS } from "@/components/domain/EslesmisCihazlarKarti";

const TEL = { kimlik: "y2", ad: "samsung SM-S918B", tarih: "2026-12-15T20:19:45", sonGorulme: "" };

beforeEach(() => {
  mockGet.mockReset();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const bekle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

it("KRİTİK TE-8 GEÇ GELEN VERİ: ekran açıkken eşleşme kodu TÜKETİLİR → sonraki yoklama YENİ kodu Ayarlar'a iletir", async () => {
  const kod = jest.fn();
  mockGet.mockResolvedValueOnce({ cihazlar: [], kod: "AAAA1111" }).mockResolvedValue({ cihazlar: [TEL], kod: "BBBB2222" });
  const u = render(<EslesmisCihazlarKarti onKodYenilendi={kod} />);
  await bekle();
  expect(kod).toHaveBeenLastCalledWith("AAAA1111");
  await act(async () => {
    jest.advanceTimersByTime(LISTE_YENILEME_MS);
  });
  await bekle();
  expect(kod).toHaveBeenLastCalledWith("BBBB2222");
  expect(u.getByTestId("eslesmis-y2")).toBeTruthy();
  u.unmount();
});

it("TE-8: geri çağırma değişse de yoklama yeniden KURULMAZ (fazladan istek yok); yeni geri çağırma kullanılır", async () => {
  mockGet.mockResolvedValue({ cihazlar: [], kod: "CCCC3333" });
  const ilk = jest.fn();
  const ikinci = jest.fn();
  const u = render(<EslesmisCihazlarKarti onKodYenilendi={ilk} />);
  await bekle();
  const n = mockGet.mock.calls.length;
  u.rerender(<EslesmisCihazlarKarti onKodYenilendi={ikinci} />);
  await bekle();
  expect(mockGet.mock.calls.length).toBe(n); // yeniden çizim yeni istek / zamanlayıcı başlatmadı
  await act(async () => {
    jest.advanceTimersByTime(LISTE_YENILEME_MS);
  });
  await bekle();
  expect(ikinci).toHaveBeenCalledWith("CCCC3333");
  u.unmount();
});

it("KARŞIT TE-8: eski backend (kod yok) / boş kod / liste hatası → geri çağırma YOK; geri çağırmasız kart çökmez", async () => {
  const kod = jest.fn();
  mockGet.mockResolvedValueOnce({ cihazlar: [] }).mockResolvedValueOnce({ cihazlar: [], kod: "" }).mockResolvedValue(null);
  const u = render(<EslesmisCihazlarKarti onKodYenilendi={kod} />);
  await bekle();
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      jest.advanceTimersByTime(LISTE_YENILEME_MS);
    });
    await bekle();
  }
  expect(kod).not.toHaveBeenCalled();
  expect(u.getByTestId("eslesmis-hata")).toBeTruthy();
  u.unmount();
  mockGet.mockResolvedValue({ cihazlar: [], kod: "DDDD4444" });
  const v = render(<EslesmisCihazlarKarti />);
  await bekle();
  v.unmount();
});
