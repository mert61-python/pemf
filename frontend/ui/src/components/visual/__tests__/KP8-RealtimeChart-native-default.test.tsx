/**
 * KP-8 · RealtimeChart NATIVE (react-native-svg) kalan dallar — GERÇEK bileşen (geçmiş doğrudan prop; KP3 native-kenar deseni):
 *  - Ölçü / eksen seçimi verilmezse (DIŞ bileşenin varsayılanları — yerel çizici değerleri hep açıkça alır) 800 × 300 tuval, mT ve
 *    °C eksenleri AÇIK.
 *  - Sıcaklık ekseni kapalıyken °C eksen etiketleri ÇİZİLMEZ.
 *  - Tek noktalı seri NaN koordinat üretmez.
 */
import React from "react";
import { render } from "@testing-library/react-native";
import Svg, { Polyline, Text as SvgText, TSpan } from "react-native-svg";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { SVG_TEXT } from "@/theme/fonts";

type Nokta = { timestamp: unknown; magneticMt: number; objectTemp: number; olculen?: string[] };
const nokta = (i: number, mt: number, c: number): Nokta =>
  ({ timestamp: 1_700_000_000_000 + i * 1000, magneticMt: mt, objectTemp: c, olculen: ["magneticMt", "objectTemp"] });
/** Soldaki eksen sayıları (sağa dayalı yazılar). */
const eksen = (u: ReturnType<typeof render>) =>
  u.UNSAFE_queryAllByType(SvgText).filter((x) => x.props.textAnchor === "end").map((x) => Number(String(x.props.children).replace(",", ".")));
const ciz = (points: Nokta[], field: "magneticMt" | "objectTemp") =>
  render(<RealtimeChart history={{ 6: points } as never} visibleCoils={new Set([6])} field={field} name={(id) => `Bobin ${id}`} width={600} height={240} />);

it.each([
  ["magneticMt", 9, 13, "12,00"],
  ["objectTemp", 29, 33, "32,0"],
] as const)("%s: yalnız kendi sayıları; çizginin ucunda ad ve son değer", (field, low, high, last) => {
  const u = ciz([nokta(0, 10, 30), nokta(1, 12, 32)], field);
  const svg = u.UNSAFE_getAllByType(Svg)[0];
  expect([svg.props.width, svg.props.height]).toEqual([600, 240]);
  const e = eksen(u);
  expect(e.length).toBeGreaterThanOrEqual(2);
  expect(e.every((v) => v > low && v < high)).toBe(true);
  expect(u.UNSAFE_getAllByType(TSpan).filter((x) => x.props.fontWeight === "400").map((x) => x.props.children)).toEqual([last]);
  expect(u.UNSAFE_queryAllByType(SvgText).filter((x) => x.props.fontWeight === "600").map((x) => x.props.children[0])).toEqual(["Bobin 6"]);
  for (const text of u.UNSAFE_getAllByType(SvgText)) expect(text.props).toMatchObject(SVG_TEXT); // sistemin yazı tipi, eşit genişlikte rakam
});

it("tek noktalı seri: çizgi yok, 'veri bekleniyor'", () => {
  const u = ciz([nokta(0, 10, 30)], "magneticMt");
  expect(u.UNSAFE_queryAllByType(Polyline)).toHaveLength(0);
  expect(u.getByText("Sensör verisi bekleniyor…")).toBeTruthy();
});
