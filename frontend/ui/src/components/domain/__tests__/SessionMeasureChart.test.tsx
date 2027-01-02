// Author: mertaygn, cglrgrkn
/** Seans ölçüm grafiği: adlar çizginin ucunda ve üst üste binmez; yatay eksen günün saati; ölçülmeyen örnek çizilmez. */
import React from "react";
import { StyleSheet, Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Text as SvgText } from "react-native-svg";
import { SessionMeasureChart, toSeries, type MeasureSeries } from "@/components/domain/SessionMeasureChart";
import { SVG_TEXT } from "@/theme/fonts";
import { colors } from "@/theme/tokens";

const START = 1_790_000_000;
const flat = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, number>;
const draw = (series: MeasureSeries[], width: number, nameOf = (coil: number) => `Bobin ${coil}`) => {
  const u = render(<SessionMeasureChart series={series} title="Sıcaklık" unit="°C" digits={1} nameOf={nameOf} testID="chart" />);
  fireEvent(u.getByTestId("chart"), "layout", { nativeEvent: { layout: { width, height: 0 } } });
  return u;
};
const line = (coil: number, last: number): MeasureSeries => ({ coil, points: [{ ts: START, value: 24 }, { ts: START + 1800, value: last }] });
const clocks = (u: ReturnType<typeof draw>) => u.UNSAFE_getAllByType(SvgText).filter((n) => n.props.textAnchor === "middle").map((n) => String(n.props.children));
const at = (minute: number, seconds = false) =>
  new Date((START + minute * 60) * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) });

it("örnekler bobine göre ayrılır (numara sırası, dizgi numara dahil); bobini, zamanı ya da değeri olmayan atlanır", () => {
  const sample = (coil_id: unknown, sample_ts: unknown, value: unknown) => ({ coil_id, sample_ts, value }) as { coil_id?: number; sample_ts?: number; value?: number };
  const samples = [sample("6", 2, 1.3), sample(1, 1, 30), sample(1, 2, 31), sample(1, 3, null), sample(1, undefined, 32), sample(undefined, 4, 33), sample(2, 5, Infinity)];
  expect(toSeries(samples, (x) => x.value)).toEqual([{ coil: 1, points: [{ ts: 1, value: 30 }, { ts: 2, value: 31 }] }, { coil: 6, points: [{ ts: 2, value: 1.3 }] }]);
});

it("KRİTİK: bütün çizgiler tek renk; adları ve son değerleri uçta, yakın değerlerde de üst üste binmez ve çizimin içinde kalır", () => {
  for (const values of [[33.4, 31.1, 29.8, 28], [24.1, 24.1, 24.1, 24.1, 24, 24, 24], [40, 40, 40, 40, 40, 40, 40]]) {
    const u = draw(values.map((v, i) => line(i + 1, v)), 500);
    const labels = u.UNSAFE_getAllByType(Text).filter((n) => /^Bobin \d$/.test(String(n.props.children)));
    expect(labels).toHaveLength(values.length);
    const height = flat(labels[0]).lineHeight;
    const tops = labels.map((n) => flat(n.parent as never).top).sort((a, b) => a - b);
    for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(height - 0.01);
    expect(tops[0]).toBeGreaterThanOrEqual(0);
    expect(tops[tops.length - 1] + height).toBeLessThanOrEqual(220);
    u.unmount();
  }
  const u = draw([line(1, 33.4), line(2, 31.1)], 500);
  expect(u.getByText("33,4")).toBeTruthy();
  const strokes = u.UNSAFE_root.findAll((n: { props: { points?: unknown; stroke?: unknown } }) => typeof n.props.points === "string").map((n: { props: { stroke?: unknown } }) => n.props.stroke);
  expect(new Set(strokes)).toEqual(new Set([colors.data]));
  expect(u.getByTestId("chart").props).toMatchObject({ accessibilityRole: "image", accessibilityLabel: "Sıcaklık: Bobin 1 33,4 °C, Bobin 2 31,1 °C" });
});

it("yatay eksen günün saati, dar grafikte daha az etiket; bir dakikadan sık adımda saniye de yazar", () => {
  expect(clocks(draw([line(1, 33)], 700))).toEqual([0, 10, 20, 30].map((m) => at(m)));
  expect(clocks(draw([line(1, 33)], 300)).length).toBeLessThan(4);
  const short = [{ coil: 1, points: [{ ts: START, value: 24 }, { ts: START + 60, value: 25 }] }];
  expect(clocks(draw(short, 700))[1]).toBe(at(0.2, true));
});

describe("GK6 YENİ-A20: sol eksenin sayıları kesilmez", () => {
  /** Sol eksen etiketlerinin başladığı yer (Inter: rakam yazı boyunun ~0,62, virgül ~0,28 katı) ve çizgilerin başladığı yer. */
  const leftAxis = (width: number, first: number, last: number) => {
    const u = draw([{ coil: 1, points: [{ ts: START, value: first }, { ts: START + 1800, value: last }] }], width);
    const labels = u.UNSAFE_getAllByType(SvgText).filter((n) => n.props.textAnchor === "end");
    const starts = labels.map((n) => n.props.x - [...String(n.props.children)].reduce((w, c) => w + (c === "," ? 0.28 : 0.62), 0) * n.props.fontSize);
    return { texts: labels.map((n) => String(n.props.children)), start: Math.min(...starts), plot: labels[0].props.x + 8 };
  };
  it("KRİTİK: iki ondalıklı ('30,50') ve üç basamaklı etiket dar ve geniş çizimde çerçevenin içinde", () => {
    for (const width of [280, 330, 700]) {
      const fine = leftAxis(width, 30.5, 30.62);
      expect(fine.texts).toContain("30,50");
      expect(fine.start).toBeGreaterThanOrEqual(0);
      const long = leftAxis(width, -100.12, -100.02);
      expect(long.texts.some((x) => x.length > 6)).toBe(true);
      expect(long.start).toBeGreaterThanOrEqual(0);
    }
  });
  it("kısa etikette boşluk eskisi gibi: darda 40, genişte 48", () => {
    expect([leftAxis(330, 24, 33).plot, leftAxis(700, 24, 33).plot]).toEqual([40, 48]);
  });
});

it("eksen yazıları sistemin yazı tipiyle, eşit genişlikte rakamla çizilir (svg yazısı bunları kendiliğinden almaz)", () => {
  const texts = draw([line(1, 33)], 700).UNSAFE_getAllByType(SvgText);
  expect(texts.length).toBeGreaterThan(4);
  for (const text of texts) expect(text.props).toMatchObject(SVG_TEXT);
});

it("uzun ad geniş grafikte tek satıra sığacak yer alır; dar grafikte sarar ve alttaki adı itmez", () => {
  const nameOf = (coil: number) => (coil === 6 ? "Kabin sensörü (MLX)" : `Bobin ${coil}`);
  const wide = draw([line(6, 30), line(1, 29.9)], 600, nameOf);
  const narrow = draw([line(6, 30), line(1, 29.9)], 300, nameOf);
  const box = (u: ReturnType<typeof draw>, name: string) => {
    let n = u.getByText(name).parent;
    while (n && flat(n as never).top === undefined) n = n.parent;
    return flat(n as never);
  };
  const gap = (u: ReturnType<typeof draw>) => box(u, "Bobin 1").top - box(u, nameOf(6)).top;
  expect(box(wide, nameOf(6)).width).toBeGreaterThan(box(narrow, nameOf(6)).width);
  expect(gap(narrow)).toBeGreaterThan(gap(wide));
});
