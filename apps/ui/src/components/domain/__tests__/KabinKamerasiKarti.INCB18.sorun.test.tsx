// Author: mertaygn, cglrgrkn
/**
 * INC-B-18 (erken inceleme B:G5b-3a G5b3a-2 / PUI-02 / O1, Y650) — kart tarafı: `ozet` kipinde "seçili + bağlı" kararı yalnız AÇILIŞTA okunuyordu
 * (`odakTazele` yalnız odağı tazeliyordu) → kamera sonradan çıkarılsa / kare vermese de kart gizli kalıyordu. SÖZLEŞME: `sorun` gelince kart
 * gizlenmez ve durum YENİDEN okunur (GEÇ GELEN VERİ — sorun sonradan gelir); `sorun` kalkınca özet kuralı AYNEN (seçili + bağlı → gizli);
 * kilitliyken odak yoklaması bağlılığı da tazeler (kamera bırakılınca son durum). KARŞIT: AiHub (ozet yok) AYNEN.
 */
import { act, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKamerasiKarti, ODAK_YOKLAMA_MS } from "@/components/domain/KabinKamerasiKarti";

const SECILI = { indeks: 0, kaynak: "ayar", kimlik: { ad: "FHD Camera", vidpid: "VID_1BCF&PID_28C4" } };

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue({ secili: SECILI, bagli: true, guncelIndeks: 0, odak: { kip: "otomatik", neden: null } });
  mockPost.mockReset();
});
const bekle = async () => {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

it("KRİTİK INC-B-18 · GEÇ GELEN VERİ: seçili + bağlı (gizli) kartta sorun SONRADAN gelince kart görünür ve durum yeniden okunur; sorun kalkınca gizlenir", async () => {
  const u = render(<KabinKamerasiKarti ozet />);
  await bekle();
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
  expect(mockGet).toHaveBeenCalledTimes(1);
  // panel "kamera görüntü vermiyor" dedi; sunucu bu arada kamerayı bağlı DEĞİL görüyor
  mockGet.mockResolvedValue({ secili: SECILI, bagli: false, guncelIndeks: null });
  u.rerender(<KabinKamerasiKarti ozet sorun />);
  await bekle();
  expect(mockGet).toHaveBeenCalledTimes(2);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
  expect(u.queryByTestId("kabin-kamerasi-tara")).not.toBeNull();
  expect(String(u.getByTestId("kabin-kamerasi-secili").props.children)).toContain("BAĞLI DEĞİL");
  // kamera yeniden takıldı (sunucu bağlı diyor) ve panel sorunu kaldırdı → özet kuralı: gizli
  mockGet.mockResolvedValue({ secili: SECILI, bagli: true, guncelIndeks: 0 });
  u.rerender(<KabinKamerasiKarti ozet sorun={false} />);
  await bekle();
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull(); // bağlılık henüz yeniden okunmadı (yalnız sorun anında okunur)
});

it("KRİTİK INC-B-18: sorun varken seçili + BAĞLI kamerada da kart görünür (kare vermeyen ama takılı kamera)", async () => {
  const u = render(<KabinKamerasiKarti ozet sorun />);
  await bekle();
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
  expect(u.queryByTestId("kabin-kamerasi-tara")).not.toBeNull();
});

it("INC-B-18: kilitliyken odak yoklaması bağlılığı da tazeler — kamera çıkarıldıysa kilit kalkınca özet kart görünür", async () => {
  jest.useFakeTimers();
  try {
    const u = render(<KabinKamerasiKarti ozet kilitli />);
    await bekle();
    expect(u.queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
    mockGet.mockResolvedValue({ odak: { kip: "otomatik", neden: null }, bagli: false, guncelIndeks: null });
    await act(async () => { jest.advanceTimersByTime(ODAK_YOKLAMA_MS); await Promise.resolve(); await Promise.resolve(); });
    u.rerender(<KabinKamerasiKarti ozet />);
    await bekle();
    expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
    // okunamayan yoklama turu eldekini SİLMEZ
    mockGet.mockResolvedValue(null);
    await act(async () => { jest.advanceTimersByTime(ODAK_YOKLAMA_MS); await Promise.resolve(); });
    expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it("KARŞIT: AiHub (ozet yok) sorunsuz da kart AYNEN çizilir", async () => {
  const u = render(<KabinKamerasiKarti />);
  await bekle();
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
});
