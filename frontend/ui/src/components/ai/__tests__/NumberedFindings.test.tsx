// Author: mertaygn, cglrgrkn
/** Görüntüdeki numara ile yanındaki listenin numarası aynıdır; ekran okuyucu satırı tek cümlede okur. Yerleşim: `utils/numberedFindings`. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet } from "react-native";
import { render, screen, within } from "@testing-library/react-native";
import { FindingCloseUp, FindingList, FindingMarks, NumberBadge } from "@/components/ai/NumberedFindings";
import { colors } from "@/theme/tokens";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;

const marks = [
  { id: 1, label: "1", box: [100, 50, 300, 150], center: [200, 100] },
  { id: 2, label: "2", box: null, center: [20, 180] },
];
const frames = () => screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.borderColor === colors.accent && flat(n.props.style)?.borderWidth === 2);
const draw = (ek: { frames?: boolean } = {}) => render(<FindingMarks testID="numaralar" marks={marks} image={{ w: 400, h: 200 }} shown={{ width: 200, height: 100 }} {...ek} />);

it("numaralar görüntünün üstünde, basılmayı engellemez ve yazı büyütmesiyle görüntüyü örtmez; kutusu olan bulgunun çerçevesi gösterilen ölçüde", () => {
  draw();
  expect(screen.getByTestId("numaralar").props.pointerEvents).toBe("none");
  expect(["1", "2"].map((n) => screen.getByText(n).props.maxFontSizeMultiplier)).toEqual([1, 1]);
  expect(frames().map((f: Node) => flat(f.props.style))).toEqual([expect.objectContaining({ left: 50, top: 25, width: 100, height: 50 })]);
});

it("`quiet`: bulgu olmayan yerin adı koyu zeminde açık yazıdır; bulgununki vurgu renginde", () => {
  render(<FindingMarks testID="numaralar" marks={[{ ...marks[1], label: "A1", quiet: true }, { ...marks[0], label: "A2" }]} image={{ w: 400, h: 200 }} shown={{ width: 200, height: 100 }} />);
  const look = (label: string) => [flat(screen.getByText(label).props.style).color, flat(screen.getByText(label).parent?.parent?.props.style).backgroundColor];
  expect(look("A1")).toEqual([colors.text, colors.scrim]);
  expect(look("A2")).toEqual([colors.onAccent, colors.accent]);
});

it("`FindingCloseUp`: fotoğrafın o bölümü kutuyu doldurur, işaretler ve çerçeveler büyütülmüş yerlerinde", () => {
  // 400 × 200 fotoğrafın 100 × 50'lik bölümü 200 × 100 kutuda: iki kat.
  render(<FindingCloseUp testID="yakin" uri="file:///plaka.jpg" area={[200, 60, 300, 110]} image={{ w: 400, h: 200 }} shown={{ width: 200, height: 100 }}
    marks={[{ id: 1, label: "A1", box: null, center: [220, 80], quiet: true }, { id: 2, label: "A2", box: [260, 70, 280, 90], center: [270, 80] }]} />);
  const photo = screen.getByTestId("yakin-foto").props;
  expect(photo.source).toEqual({ uri: "file:///plaka.jpg" });
  expect(flat(photo.style)).toMatchObject({ left: -400, top: -120, width: 800, height: 400 });
  expect(frames().map((f: Node) => flat(f.props.style))).toEqual([expect.objectContaining({ left: 120, top: 20, width: 40, height: 40 })]);
  const badge = flat(screen.getByText("A1").parent?.parent?.props.style) as { left: number; top: number; minWidth: number };
  expect([badge.left + badge.minWidth / 2, badge.top + badge.minWidth / 2]).toEqual([40, 40]); // kuyunun tam üstünde
});

it("`frames={false}`: çerçevesi görüntüye çizilmiş gelen bulguda yalnız numara", () => {
  draw({ frames: false });
  expect(frames()).toHaveLength(0);
  expect(screen.getAllByText(/^[12]$/)).toHaveLength(2);
});

it("liste satırı: numaralar · ad · değer · not; olmayan parça ne yazılır ne okunur", () => {
  render(<FindingList testID="liste" rows={[
    { key: "a", labels: ["1", "3"], name: "Eritrosit", value: "2", note: "Görüntüde iki", testID: "satir-a" },
    { key: "b", labels: [], name: "Agrege" },
  ]} />);
  expect(screen.getByTestId("satir-a").props.accessibilityLabel).toBe("1, 3 · Eritrosit · 2 · Görüntüde iki");
  expect(within(screen.getByTestId("satir-a")).getAllByText(/./).map((x) => x.props.children)).toEqual(["1", "3", "Eritrosit", "Görüntüde iki", "2"]);
  expect(screen.getByLabelText("Agrege")).toBeTruthy();
});

it.each([["#0072B2", 1], ["#E69F00", 1], ["red;", 0], ["#FFF", 0], [undefined, 0]])("çerçeve rengi %s → %d renk işareti", (color, adet) => {
  render(<FindingList rows={[{ key: "a", labels: [], name: "Eritrosit", color }]} />);
  const swatches = screen.queryAllByTestId("hucre-rengi");
  expect(swatches.map((x) => flat(x.props.style).backgroundColor)).toEqual(adet ? [color] : []);
});

it("tek başına numara rozeti (çubuklarda) koyu yazı, sarı zemin", () => {
  render(<NumberBadge label="4" />);
  expect(flat(screen.getByText("4").props.style).color).toBe(colors.onAccent);
  expect(flat(screen.getByText("4").parent?.parent?.props.style).backgroundColor).toBe(colors.accent);
});
