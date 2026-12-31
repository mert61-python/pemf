// Author: mertaygn, cglrgrkn
/**
 * DA-41 — telefon uygulamasında ders, sözünü ettiği düğmeyi dokunuşu geçiren halkayla gösterir; gösteremiyorsa balon düğmenin adını söyler.
 * Karartma çizilmez. GERÇEK: OgreticiProvider, TutorialLayer, izleme kancası, depo. SAHTE: öğeyi bulan işlev (gerçeği `nativeTarget.DA41.fabric`).
 */
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: true, height: 800 }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockBul = jest.fn();
jest.mock("@/tutorial/nativeTarget", () => ({ findNativeTarget: (_katman: unknown, h: unknown) => mockBul(h) }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import type { Adim } from "@/tutorial/engine";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { tanitimDeposu } from "@/tutorial/tourCard";

let o: ReturnType<typeof useOgretici> = null;
const Yakala = () => ((o = useOgretici()), null);
const adim = (id: string, hedef: Adim["hedef"], metin = "Buradan ekleyin."): Adim => ({ id, ekran: null, hedef, metin: () => metin, beklenen: "ileri" });
const YER = { x: 16, y: 96, w: 108, h: 52 };
const kaydir = jest.fn();

async function baslat(adimlar: Adim[]) {
  defteriBosalt();
  bolumKaydet("veterinarian", "telefon", { id: "v1", baslik: () => "v1", ekranlar: [], adimlar });
  const u = render(<OgreticiProvider><TutorialLayer /><Yakala /></OgreticiProvider>);
  await act(async () => {});
  await act(async () => void o!.baslat("v1"));
  return u;
}
type Cizim = Awaited<ReturnType<typeof baslat>>;
const sure = (ms = 400) => act(async () => jest.advanceTimersByTime(ms));
const halka = (u: Cizim) => {
  const h = u.queryByTestId("ogretici-halka");
  return h && (StyleSheet.flatten(h.props.style) as object);
};
const ad = (u: Cizim) => u.queryByTestId("ogretici-hedef-adi")?.props.children ?? null;

beforeEach(() => {
  jest.useFakeTimers();
  kaydir.mockClear();
  mockBul.mockReset().mockReturnValue(null);
});
afterEach(() => {
  act(() => tanitimDeposu.kapat("kullanici"));
  jest.useRealTimers();
});

it("KRİTİK SIRA: düğme sonradan çizilir → önce adı söylenir, bulununca halka; dokunuş halkadan geçer, karartma yok; adım değişince eskisi kalmaz", async () => {
  const u = await baslat([adim("1", "a"), adim("2", null), adim("3", "b")]);
  expect([halka(u), ad(u)]).toEqual([null, null]); // testID'li, henüz çizilmemiş: uydurma ad söylenmez
  mockBul.mockReturnValue({ rect: null, name: "Hasta Ekle", reveal: null });
  await sure();
  expect([halka(u), ad(u)]).toEqual([null, 'Ekranda arayın: "Hasta Ekle"']);
  mockBul.mockReturnValue({ rect: YER, name: "Hasta Ekle", reveal: null });
  await sure();
  expect(halka(u)).toMatchObject({ left: 16, top: 96, width: 108, height: 52, borderWidth: 3 });
  expect(ad(u)).toBeNull();
  expect(u.getByTestId("ogretici-halka-katmani").props.pointerEvents).toBe("none");
  expect(u.queryAllByTestId("ogretici-karartma")).toHaveLength(0);
  await act(async () => void o!.ileri());
  expect(halka(u)).toBeNull();
  mockBul.mockClear();
  await sure(1200);
  expect(mockBul).not.toHaveBeenCalled(); // hedefsiz adımda ölçülmez
  mockBul.mockReturnValue(null);
  await act(async () => void o!.ileri());
  expect([halka(u), ad(u), mockBul.mock.calls]).toEqual([null, null, [["b"]]]);
  await act(async () => void fireEvent.press(u.getByTestId("ogretici-atla")));
  await sure(500); // balon çift basış için kısa süre yerinde kalır
  mockBul.mockClear();
  await sure(1200);
  expect([u.queryAllByTestId("ogretici-halka-katmani").length, mockBul.mock.calls.length]).toEqual([0, 0]);
});

it("KRİTİK: görünür yere adım başına BİR kez kaydırılır", async () => {
  mockBul.mockReturnValue({ rect: null, name: null, reveal: kaydir });
  const u = await baslat([adim("1", "a"), adim("2", "b")]);
  await sure(2000);
  expect(kaydir).toHaveBeenCalledTimes(1);
  await act(async () => void o!.ileri());
  expect([kaydir.mock.calls.length, ad(u)]).toEqual([2, null]);
});

it.each([
  ["öğe hiç bulunamadı → adı dersten okunur", null, "Buradan ekleyin.", 'Ekranda arayın: "Kaydet"'],
  ["metin adı zaten söylüyor", null, "Kaydet'e dokunun.", null],
  ["ad cümle kadar uzun (kartın bütün yazısı)", { rect: null, name: "x".repeat(41), reveal: null }, "Buradan ekleyin.", null],
  ["en uzun ad", { rect: null, name: "x".repeat(40), reveal: null }, "Buradan ekleyin.", `Ekranda arayın: "${"x".repeat(40)}"`],
])("%s", async (_ad, bulunan, metin, beklenen) => {
  mockBul.mockReturnValue(bulunan);
  const u = await baslat([adim("1", { ad: () => "Kaydet" }, metin)]);
  expect(ad(u)).toBe(beklenen);
});
