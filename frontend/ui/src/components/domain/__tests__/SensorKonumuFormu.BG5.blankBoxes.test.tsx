// Author: mertaygn, cglrgrkn
/**
 * BG5 — kabin sensörü konumunda boş kutu uyarısız "0 cm" kaydediliyordu; form her açılışta boş geliyordu (yalnız sol yazılınca kayıt
 * "sol 21 · ön 0 · yükseklik 0"). Önceki konum kutulara dolu gelir; boş / sayı olmayan kutu adıyla söylenir, kayıt gitmez.
 * GERÇEK: KabinSensoruKarti, SensorKonumuFormu, katalog; sahte: apiClient + canlı veri bağlamı.
 */
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: (...a: unknown[]) => mockPost(...a), apiDelete: jest.fn() }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { activeTreatment: { isActive: true }, coils: [] } }) }));

import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const previous = { id: 1, zaman_epoch: 1, serbest: false, sol_cm: 10, on_cm: 12.5, yukseklik_cm: 8, not_metni: "plaka yanı" };
type View = ReturnType<typeof render>;
const boxes = (u: View) => ["sol", "on", "yukseklik", "not"].map((k) => u.getByTestId(`sensor-konumu-${k}`).props.value);
let now = 1_000_000;
/** Ortak düğme 400 ms içindeki ikinci basışı yutar (çift kayıt gitmez) → denemeler arasında saat ilerler. */
const save = (u: View) => act(async () => { now += 1000; fireEvent.press(u.getByTestId("sensor-konumu-kaydet")); });
const error = (u: View) => u.getByTestId("sensor-konumu-hata").props.children;

beforeEach(() => { jest.spyOn(Date, "now").mockImplementation(() => now); mockGet.mockReset(); mockPost.mockReset(); mockPost.mockResolvedValue({ status: "success" }); });
afterEach(async () => { jest.restoreAllMocks(); __bayrakTestiAyarla(null); await act(async () => { await dilSec("tr", depo); }); });

async function open(konum: unknown) {
  mockGet.mockResolvedValue({ aktif: true, konum });
  const u = render(<KabinSensoruKarti />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await act(async () => undefined);
  fireEvent.press(u.getByTestId("kabin-sensoru-konum-dugmesi"));
  return u;
}

it("KRİTİK: önceki konum dolu gelir (virgülle, notu gelmez); yalnız sol değişince ötekiler korunur", async () => {
  const u = await open(previous);
  expect(boxes(u)).toEqual(["10", "12,5", "8", ""]);
  fireEvent.changeText(u.getByTestId("sensor-konumu-sol"), "21");
  await save(u);
  expect(mockPost.mock.calls[0][1]).toEqual({ serbest: false, solCm: 21, onCm: 12.5, yukseklikCm: 8, notMetni: "" });
});

it("KRİTİK: boş kutu 0 cm sayılmaz; hangi kutular olduğu ve çıkış yolu söylenir, kayıt gitmez", async () => {
  const u = await open(null);
  fireEvent.changeText(u.getByTestId("sensor-konumu-sol"), "21");
  await save(u);
  expect(mockPost).not.toHaveBeenCalled();
  expect(error(u)).toBe("Şu kutulara sayı yazın: Ön çıkıntıdan (cm) · Tabandan yükseklik (cm). Konum belli değilse «Serbest (konumsuz)» düğmesine basın.");
  fireEvent.changeText(u.getByTestId("sensor-konumu-on"), "a5");
  fireEvent.changeText(u.getByTestId("sensor-konumu-yukseklik"), "0");
  await save(u);
  expect(error(u)).toContain("yazın: Ön çıkıntıdan (cm). Konum"); // yazılmış 0 geçerlidir
  expect(mockPost).not.toHaveBeenCalled();
});

it("boş kutularla «Serbest (konumsuz)» yine kaydedilir", async () => {
  const u = await open({ ...previous, serbest: true, sol_cm: null, on_cm: null, yukseklik_cm: null });
  expect(boxes(u)).toEqual(["", "", "", ""]);
  await act(async () => { fireEvent.press(u.getByTestId("sensor-konumu-serbest")); });
  expect(mockPost.mock.calls[0][1]).toEqual({ serbest: true, notMetni: "" });
});

it("önceki kayıt «Serbest» ise üstünde kalmış eski sayılar kutulara gelmez", async () => {
  expect(boxes(await open({ ...previous, serbest: true }))).toEqual(["", "", "", ""]);
});

it("İngilizce uyarı", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec("en", depo); });
  const u = await open(null);
  await save(u);
  expect(error(u)).toMatch(/^Type a number in: .+ If the position is not known, press “.+”\.$/);
});

describe("GEÇ GELEN VERİ: önceki konum form açıldıktan sonra gelir", () => {
  async function late(before: (u: View) => void) {
    let deliver: (v: unknown) => void = () => undefined;
    mockGet.mockReturnValue(new Promise((r) => { deliver = r; }));
    const u = render(<KabinSensoruKarti />);
    fireEvent.press(u.getByTestId("kabin-sensoru-konum-dugmesi"));
    before(u);
    await act(async () => deliver({ aktif: true, konum: previous, hazir: [{ ad: { tr: "A1", en: "A1" }, sol_cm: 1, on_cm: 2, yukseklik_cm: 3 }] }));
    return u;
  }
  it("KRİTİK: henüz bir şey yazılmadıysa kutular o zaman dolar", async () => {
    expect(boxes(await late(() => undefined))).toEqual(["10", "12,5", "8", ""]);
  });
  it("yazılmaya başlandıysa yazılan ezilmez", async () => {
    const u = await late((v) => fireEvent.changeText(v.getByTestId("sensor-konumu-sol"), "21"));
    expect(boxes(u)).toEqual(["21", "", "", ""]);
  });
});
