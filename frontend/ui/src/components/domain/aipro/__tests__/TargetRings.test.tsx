// Author: mertaygn, cglrgrkn
/**
 * Kare üstündeki hedef halkaları: seyrekken tam dokunma boyunda (telefonda 48) ve numaralı; sık kuyularda (24 kuyulu plaka) en yakın iki hedefin arasına sığar, numara
 * yazılmaz. Eskiden tam boy halkalar üst üste biniyordu: dokunulan kuyu yerine sonra çizilen komşusu seçiliyordu.
 */
import { StyleSheet } from "react-native";
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { HedefHalkalari } from "../HedefSecici";

type Hedef = { id: number; label: string; pxn?: number[]; reliability: number; secili?: boolean };
const hedef = (id: number, x: number, y: number): Hedef => ({ id, label: `K${id}`, pxn: [x, y], reliability: 0.9 });
const kutu = { width: 400, height: 300 };
const onSec = jest.fn();
const ciz = (hedefler: Hedef[], seciliId = 0) => render(<HedefHalkalari hedefler={hedefler as never} seciliId={seciliId} onSec={onSec} kutu={kutu} />);
const olcu = (id: number) => {
  const { left, top, width, height, minWidth, minHeight } = StyleSheet.flatten(screen.getByTestId(`hedef-halka-${id}`).props.style);
  return { left: left as number, top: top as number, width: width as number, height, minWidth, minHeight };
};

it("seyrek hedefler: tam boy halka, ortası hedefin üstünde, içinde numarası", () => {
  ciz([hedef(1, 0.25, 0.5), hedef(2, 0.75, 0.5)]);
  expect(olcu(1)).toEqual({ left: 76, top: 126, width: 48, height: 48, minWidth: 48, minHeight: 48 });
  expect(within(screen.getByTestId("hedef-halka-2")).queryAllByText("2")).toHaveLength(1);
});

it("KRİTİK sık hedefler: halkalar birbirine binmez, her birinin ortası kendi hedefidir; numara sığmaz, seçim çalışır", () => {
  const hedefler = Array.from({ length: 24 }, (_, i) => hedef(i + 1, 0.3 + (i % 6) * 0.05, 0.3 + Math.floor(i / 6) * 0.08)); // aralık 20 / 24
  ciz(hedefler, 8);
  const yer = hedefler.map((h) => olcu(h.id));
  expect(new Set(yer.map((k) => k.width))).toEqual(new Set([20]));
  yer.forEach((a, i) => {
    expect([a.left + 10, a.top + 10]).toEqual([Math.round(hedefler[i].pxn![0] * 400 - 10) + 10, Math.round(hedefler[i].pxn![1] * 300 - 10) + 10]);
    yer.slice(i + 1).forEach((b) => expect(Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top))).toBeGreaterThanOrEqual(19)); // yuvarlama payı 1
  });
  expect(screen.queryAllByText(/^\d+$/)).toHaveLength(0);
  expect(screen.getByTestId("hedef-halka-8").props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByTestId("hedef-halka-9"));
  expect(onSec).toHaveBeenLastCalledWith(9);
});

it("üst üste iki hedef: halka görünmeyecek kadar küçülmez; yeri bilinmeyen hedef halka boyunu etkilemez", () => {
  ciz([hedef(1, 0.5, 0.5), hedef(2, 0.5, 0.5), { id: 3, label: "K3", reliability: 0.5 }]);
  expect(olcu(1).width).toBe(14);
  expect(screen.queryByTestId("hedef-halka-3")).toBeNull();
});
