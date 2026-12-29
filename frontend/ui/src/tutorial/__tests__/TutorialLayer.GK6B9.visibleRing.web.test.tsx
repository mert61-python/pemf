/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-B9 — vurgu çerçevesi öğenin GÖRÜNEN kısmını sarar: telefonda fotoğraf alanı alt menünün arkasına uzanınca çerçeve "Kedim" ve
 * "Ayarlar" yazılarını kesiyordu. GERÇEK: OgreticiProvider, TutorialLayer, web ölçücüsü. SAHTE: öğelerin kutuları (jsdom yerleşim hesaplamaz;
 * sayılar 390 × 844 karesinden).
 */
import * as RN from "react-native";
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, gercekSnapshot: {}, donanimBelirsiz: false }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/components/domain/LangCard", () => ({ useDilSecimi: () => ({ etkin: "tr", sec: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ isCompact: true }) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api" } }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { OgreticiProvider, useOgretici } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { webOlcucu } from "@/tutorial/gauge";
import { bolumKaydet, defteriBosalt } from "@/tutorial/registry";
import { tanitimDeposu } from "@/tutorial/tourCard";

type Kutu = [left: number, top: number, width: number, height: number];
const PAY = 7;
const LISTE: Kutu = [0, 128, 390, 716]; // başlığın altından pencerenin altına dek
const MENU: Kutu = [0, 782, 390, 62];
let kutular: Record<string, Kutu>;

function oge(id: string, ust: Element = document.body, ozellik: Record<string, string> = {}): HTMLElement {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries({ "data-testid": id, ...ozellik })) el.setAttribute(k, v);
  el.getBoundingClientRect = () => {
    const [left, top, width, height] = kutular[id];
    return { left, top, width, height } as DOMRect;
  };
  ust.appendChild(el);
  return el;
}
const liste = (ust?: Element, id = "liste") => oge(id, ust, { style: "overflow-y: auto" });
const menu = () => oge("kabuk-alt-menu");

let o: ReturnType<typeof useOgretici> = null;
const Yakala = () => ((o = useOgretici()), null);
async function baslat() {
  const u = render(<OgreticiProvider><Yakala /><TutorialLayer olcucu={webOlcucu} /></OgreticiProvider>);
  await act(async () => void o!.baslat("b"));
  return u;
}
type Cizim = Awaited<ReturnType<typeof baslat>>;
const stil = (u: Cizim, id: string) => {
  const e = u.queryByTestId(id);
  return e && (RN.StyleSheet.flatten(e.props.style) as { left: number; top: number; width: number; height: number });
};
/** Çerçevenin kenarları: sol, üst, sağ, alt. */
const cerceve = (u: Cizim) => {
  const s = stil(u, "ogretici-vurgu");
  return s && [s.left, s.top, s.left + s.width, s.top + s.height];
};
const tam = ([l, t, w, h]: Kutu) => [l - PAY, t - PAY, l + w + PAY, t + h + PAY];
const olcumBekle = () => act(async () => jest.advanceTimersByTime(400));

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "performance"] });
  document.body.innerHTML = "";
  RN.Platform.OS = "web";
  Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  kutular = { liste: LISTE, "kabuk-alt-menu": MENU, hedef: [27, 455, 336, 376] };
  defteriBosalt();
  bolumKaydet("veterinarian", "telefon", { id: "b", baslik: () => "b", ekranlar: [], adimlar: [{ id: "1", ekran: null, hedef: "hedef", metin: () => "m", beklenen: "ileri" }] });
});
afterEach(() => {
  act(() => tanitimDeposu.kapat("kullanici"));
  jest.useRealTimers();
});

it("KRİTİK (telefon): öğe alt menünün arkasına uzanıyorsa çerçeve menünün üstünde biter; öteki kenarları ve balonun yeri değişmez", async () => {
  oge("hedef", liste());
  const u = await baslat();
  const menusuz = stil(u, "ogretici-balon-yeri");
  expect(cerceve(u)).toEqual(tam(kutular.hedef));
  menu(); // alt menü sonradan çizilir (klavye kapanınca)
  await olcumBekle();
  expect(cerceve(u)).toEqual([20, 448, 370, 782]);
  expect(stil(u, "ogretici-balon-yeri")).toEqual(menusuz);
});

it("KRİTİK: öğe yukarı kaydırılmışsa çerçeve üst başlığa binmez", async () => {
  kutular.hedef = [27, 60, 336, 376];
  oge("hedef", liste());
  menu();
  expect(cerceve(await baslat())).toEqual([20, 128, 370, 443]);
});

it("KARŞIT: tümüyle görünen öğenin çerçevesi eskisi gibi dört yandan 7 px dışarıda — menüye bitişikken ve kesirli pikselde de", async () => {
  oge("hedef", liste());
  menu();
  kutular.hedef = [27, 700, 336, 82];
  const u = await baslat();
  expect(cerceve(u)).toEqual(tam(kutular.hedef));
  kutular.hedef = [27, 700, 336, 82.5];
  await olcumBekle();
  expect(cerceve(u)).toEqual(tam(kutular.hedef));
});

it("öğenin hiçbir yeri görünmüyorsa (menünün arkasında) çerçeve çizilmez", async () => {
  kutular.hedef = [27, 790, 336, 48];
  oge("hedef", liste());
  menu();
  const u = await baslat();
  expect([cerceve(u), u.queryAllByTestId("ogretici-balon").length]).toEqual([null, 1]);
});

it("KARŞIT: menünün kendi düğmesi ve menünün üstünde açılan penceredeki öğe menüye göre kesilmez; pencerenin listesine göre kesilir", async () => {
  kutular.hedef = [4, 786, 82, 54];
  const m = menu();
  const h = oge("hedef", m);
  const u = await baslat();
  expect(cerceve(u)).toEqual(tam(kutular.hedef));
  Object.assign(kutular, { pencere: [0, 300, 390, 544], "pencere-liste": [0, 350, 390, 450], hedef: [27, 700, 336, 60] });
  h.remove();
  oge("hedef", liste(oge("pencere", document.body, { "aria-modal": "true" }), "pencere-liste"));
  await olcumBekle();
  expect(cerceve(u)).toEqual(tam(kutular.hedef));
  kutular.hedef = [27, 700, 336, 130];
  await olcumBekle();
  expect(cerceve(u)).toEqual([20, 693, 370, 800]);
});
