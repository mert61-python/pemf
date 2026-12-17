// Author: mertaygn, cglrgrkn
/**
 * TE-5 (istem 120 R1c · tezgâh 15-12): kabin kamerası sabit odakla mı otomatik odakla mı çalışıyor ekranda YOKTU (yalnız günlükte, her
 * açılışta aynı uyarı). SÖZLEŞME: kart sunucunun `odak` durumunu yazar (sabit / otomatik + neden + ne yapılacağı, TR + EN); kamera hiç
 * açılmadıysa / eski sunucuda satır YOK. GEÇ GELEN VERİ: odak ancak kamera AÇILINCA belli olur → kamera tutulurken yoklanır, bırakılınca
 * bir kez daha okunur; okunamayan tur eldeki satırı silmez; yeni kamera seçilince satır kalkar.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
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
const yanit = (odak?: object) => ({ secili: SECILI, bagli: true, guncelIndeks: 0, ...(odak ? { odak } : {}) });
const BILINMIYOR = { kip: null, deger: null, neden: null };
const OTOMATIK = { kip: "otomatik", deger: null, neden: "desteklenmiyor" };

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset();
  mockPost.mockReset();
});
afterEach(async () => {
  jest.useRealTimers();
  await act(async () => { await i18n.changeLanguage("tr"); });
});
type U = ReturnType<typeof render>;
const ac = async (kilitli = false): Promise<U> => {
  const u = render(<KabinKamerasiKarti kilitli={kilitli} />);
  await act(async () => {});
  return u;
};
const satir = (u: U) => u.queryByTestId("kabin-kamerasi-odak")?.props.children ?? null;
const ilerle = async () => {
  await act(async () => { jest.advanceTimersByTime(ODAK_YOKLAMA_MS); });
  await act(async () => {});
};

it.each([
  [{ kip: "sabit", deger: 150, neden: null }, "Odak: sabit (150)", "Focus: fixed (150)"],
  [OTOMATIK, "Odak: otomatik — bu kamera sabit odağı kabul etmiyor.", "Focus: automatic — this camera does not accept a fixed focus."],
  [{ kip: "otomatik", deger: null, neden: "net_degil" }, "Odak: otomatik — sabit odakta görüntü net değildi.", "Focus: automatic — the image was not sharp"],
])("KRİTİK TE-5: kart odak durumunu yazar (%j), TR + EN", async (odak, tr, en) => {
  mockGet.mockResolvedValue(yanit(odak));
  const u = await ac();
  expect(satir(u)).toContain(tr);
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(satir(u)).toContain(en);
});

it("KARŞIT TE-5: kamera hiç açılmadıysa / eski sunucuda (alan yok) odak satırı YOK", async () => {
  mockGet.mockResolvedValue(yanit(BILINMIYOR));
  expect(satir(await ac())).toBeNull();
  mockGet.mockResolvedValue(yanit());
  expect(satir(await ac())).toBeNull();
  mockGet.mockResolvedValue(null);
  expect(satir(await ac())).toBeNull();
});

it("KRİTİK GEÇ GELEN VERİ TE-5: odak kamera AÇILINCA belli olur → satır kendiliğinden gelir; okunamayan tur silmez; bırakılınca son durum", async () => {
  mockGet.mockResolvedValue(yanit(BILINMIYOR));
  const u = await ac(true); // kamera başka bölümde açılıyor
  expect(satir(u)).toBeNull();
  mockGet.mockResolvedValue(yanit(OTOMATIK));
  await ilerle();
  expect(satir(u)).toContain("Odak: otomatik");
  mockGet.mockResolvedValue(null);
  await ilerle();
  expect(satir(u)).toContain("Odak: otomatik");
  mockGet.mockResolvedValue(yanit({ kip: "sabit", deger: 150, neden: null }));
  u.rerender(<KabinKamerasiKarti kilitli={false} />);
  await act(async () => {});
  expect(satir(u)).toBe("Odak: sabit (150)");
});

it("TE-5: kamera tutulmuyorken yoklama YOK; yoklama eski sunucuda satırı kaldırır", async () => {
  mockGet.mockResolvedValue(yanit(OTOMATIK));
  const u = await ac();
  const n = mockGet.mock.calls.length;
  await ilerle();
  await ilerle();
  expect(mockGet.mock.calls.length).toBe(n);
  mockGet.mockResolvedValue(yanit());
  u.rerender(<KabinKamerasiKarti kilitli />);
  await ilerle();
  expect(satir(u)).toBeNull();
});

it("TE-5: başka kamera seçilince eski kameranın odak satırı kalkar", async () => {
  mockGet.mockResolvedValue(yanit(OTOMATIK));
  const u = await ac();
  mockPost.mockResolvedValueOnce({ kameralar: [{ indeks: 1, genislik: 1920, yukseklik: 1080, onizleme: null }], secili: SECILI });
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kamerasi-tara")); });
  mockPost.mockResolvedValueOnce({ secili: { indeks: 1, kaynak: "ayar" } });
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kamerasi-sec-1")); });
  expect(satir(u)).toBeNull();
});
