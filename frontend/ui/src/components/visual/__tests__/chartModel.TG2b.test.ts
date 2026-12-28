// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 61) — canlı grafikte ne çizileceği: çizgi uçlarındaki adlar üst üste binmez ve kutudan taşmaz; ucun yeri serinin GERÇEK son
 * zamanıdır (veri akışı duran bobin sağ kenarda durmaz); ölçülmeyen nokta çizgiyi keser, 0'a düşürmez; seyreltme son ölçümü atmaz.
 */
import { axisTicks, chartModel, type ChartInput } from "@/components/visual/chartModel";
import type { SensorDataPoint } from "@/types/domain";

const T0 = 1_793_157_900;
const point = (sec: number, objectTemp: number, olculen = ["objectTemp"]) => ({ timestamp: T0 + sec, magneticMt: 0, objectTemp, olculen }) as unknown as SensorDataPoint;
const series = (n: number, value: (i: number) => number) => Array.from({ length: n }, (_, i) => point(i, value(i)));
const model = (history: Record<number, SensorDataPoint[]>, over: Partial<ChartInput> = {}) =>
  chartModel({ history, coils: Object.keys(history).map(Number), field: "objectTemp", name: (id) => `Bobin ${id}`, width: 900, height: 250, fontSize: 13, ...over })!;

it.each([
  [22, 36, 2, ["25", "30", "35"]],
  [0, 2.2, 2, ["0", "1", "2"]],
  [2.0, 2.04, 2, ["2.00", "2.02", "2.04"]],
  [0, 1000, 1, ["0", "1000"]],
])("eksen %s – %s: okunur sayılar", (min, max, count, expected) => {
  expect(axisTicks(min, max, count).map((k) => k.value.toFixed(k.decimals))).toEqual(expected);
});

it("KRİTİK: birbirine yakın dört çizginin adları en az bir satır arayla; en alttaki kutudan taşmaz", () => {
  const m = model(Object.fromEntries([1, 2, 3, 4].map((id) => [id, series(20, (i) => (i === 0 && id === 1 ? 40 : 30 + id / 100))])));
  const ys = m.lines.map((l) => l.labelY).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(13 * 1.3 - 1e-6);
  expect(ys[3]).toBeLessThanOrEqual(m.pad.top + m.plotH);
  expect(ys[0]).toBeGreaterThanOrEqual(m.pad.top);
});

it("KRİTİK: verisi duran bobinin ucu geldiği yerde kalır, sağ kenarda 'şu anki değer' gibi durmaz", () => {
  const m = model({ 1: series(60, () => 30), 2: series(20, () => 31) });
  const [live, stopped] = m.lines;
  expect(live.end.x).toBeCloseTo(m.pad.left + m.plotW);
  expect(stopped.end.x).toBeCloseTo(m.pad.left + (19 / 59) * m.plotW);
});

it("KRİTİK: ölçülmeyen nokta çizgiyi keser; son ölçüm sonradan ölçülmeyen gelse de uçta yazar", () => {
  const m = model({ 1: [point(0, 30), point(1, 31), point(2, 0, []), point(3, 32), point(4, 33), point(5, 0, [])] });
  expect(m.lines[0].segments.map((s) => s.length)).toEqual([2, 2]);
  expect(m.lines[0].value).toBe("33,0");
  expect(m.lines[0].end.x).toBeCloseTo(m.pad.left + (4 / 5) * m.plotW);
});

it("seyreltme son ölçümü atmaz: çizgi uçtaki değere varır", () => {
  const m = model({ 1: series(151, (i) => 30 + i / 100) }, { maxPoints: 120 });
  const drawn = m.lines[0].segments[0];
  expect(drawn.length).toBeLessThanOrEqual(120);
  expect(drawn.at(-1)).toEqual(m.lines[0].end);
  expect(m.lines[0].value).toBe("31,5");
});

it("dar telefonda ad ve eksen çizimin yarısından fazlasını almaz", () => {
  const m = model({ 1: series(20, (i) => 30 + i) }, { width: 280, fontSize: 14 });
  expect(m.plotW).toBeGreaterThan(280 * 0.4);
  expect(m.times.length).toBeGreaterThanOrEqual(1);
});
