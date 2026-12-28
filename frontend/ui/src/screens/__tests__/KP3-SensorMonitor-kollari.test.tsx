/**
 * KP-3 C · SensorMonitorScreen kapsanmayan kolları — her test bir DAVRANIŞ iddiası:
 *  - Anlık görüntüde bobin listesi yokken 7 STM bobini durum şeridinde yine görünür (ekran boş kalmaz). SHP-11 (Y551): bobin
 *    çipi yalnız kabin dışında ÖLÇEN bobin varken (ESP) — şerit + kabin sensörü eğrisi.
 *  - Bobin çipi grafikten o bobini ÇIKARIR, ikinci basış geri ekler; bobin iki büyüklük ölçüyorsa iki grafikte de.
 *  - Grafik genişlik ölçülmeden çizilmez.
 * SAHTE: canlı veri bağlamı (girdi) · RealtimeChart (aldığı props kaydedilir).
 */
let mockSnap: { coils: { id: number; connected?: boolean; running?: boolean; measuredFields?: string[] }[] } = { coils: [] };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, sensorHistory: {}, connectionQuality: "live", telemetryStale: false }),
}));
type Pencere = { tip: string; sn?: number; bas?: number; son?: number };
const mockGrafik: { visibleCoils: Set<number>; field: string; pencere?: Pencere; onAralikSec?: (bas: number, son: number) => void }[] = [];
jest.mock("@/components/visual/RealtimeChart", () => ({
  RealtimeChart: (p: { visibleCoils: Set<number>; field: string; pencere?: Pencere; onAralikSec?: (bas: number, son: number) => void }) => { mockGrafik.push(p); return null; },
}));

import React from "react";
import { View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const son = (field = "magneticMt") => mockGrafik.filter((g) => g.field === field).at(-1)!;
async function olc(u: ReturnType<typeof render>) {
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => { for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 300 } } }); });
}

beforeEach(() => { mockGrafik.length = 0; });

it("bobin listesi yokken 7 STM bobini durum şeridinde (slot 8 yok); çip yok; grafik ölçümden önce çizilmez", async () => {
  mockSnap = { coils: [] };
  const u = render(<SensorMonitorScreen />);
  for (let id = 1; id <= 7; id++) expect(u.getByTestId(`sensor-serit-${id}`)).toBeTruthy();
  expect(u.queryByTestId("sensor-serit-8")).toBeNull();
  for (let id = 1; id <= 8; id++) expect(u.queryByLabelText(T("sensor.grafikGosterGizle", { id }))).toBeNull();
  mockSnap = { coils: [{ id: 6, connected: true, measuredFields: ["magneticMt"] }] };
  await act(async () => u.rerender(<SensorMonitorScreen />));
  expect(mockGrafik).toHaveLength(0);
  await olc(u);
  expect(mockGrafik.length).toBeGreaterThan(0);
});

it("bobin çipi iki grafikten de çıkarır / geri ekler", async () => {
  // ESP / ek sensör: bobin 3 alan + sıcaklık ölçer (SHP-11: çip ve °C yalnız böyle bir kurulumda).
  mockSnap = { coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, measuredFields: id === 3 ? ["magneticMt", "objectTemp"] : [] })) };
  const u = render(<SensorMonitorScreen />);
  await olc(u);
  expect(son().visibleCoils.has(3)).toBe(true);
  await act(async () => { fireEvent.press(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 3 }))); });
  expect(son().visibleCoils.has(3)).toBe(false);
  await act(async () => { fireEvent.press(u.getByLabelText(T("sensor.grafikGosterGizle", { id: 3 }))); });
  expect(son().visibleCoils.has(3)).toBe(true);
  expect([...son("objectTemp").visibleCoils]).toEqual([3]);
  expect(u.getAllByText(T("sensor.manyetik"))).toHaveLength(1); // başlık yalnız kabin sensörünü söylemez
});

it("KP-5 C9 · ZG-1: zaman penceresi çipleri grafiğe pencereyi iletir; grafikte seçilen aralık 'seçili' olur, 'canlıya dön' tümüne", async () => {
  mockSnap = { coils: [{ id: 6, connected: true, measuredFields: ["magneticMt"] }] };
  const u = render(<SensorMonitorScreen />);
  await olc(u);
  expect(son().pencere).toEqual({ tip: "tumu" });
  for (const [kimlik, sn] of [["zaman-600", 600], ["zaman-120", 120], ["zaman-30", 30]] as const) {
    await act(async () => { fireEvent.press(u.getByTestId(kimlik)); });
    expect(son().pencere).toEqual({ tip: "son", sn });
  }
  await act(async () => { fireEvent.press(u.getByTestId("zaman-tumu")); });
  expect(son().pencere).toEqual({ tip: "tumu" });
  expect(u.queryByTestId("zaman-secili")).toBeNull();
  await act(async () => { son().onAralikSec!(1000, 1060); });
  expect(son().pencere).toEqual({ tip: "sabit", bas: 1000, son: 1060 });
  expect(u.getByTestId("zaman-secili")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("zaman-canli")); });
  expect(son().pencere).toEqual({ tip: "tumu" });
  expect(u.queryByTestId("zaman-secili")).toBeNull();
});
