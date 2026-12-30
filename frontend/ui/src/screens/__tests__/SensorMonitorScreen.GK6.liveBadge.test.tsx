// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A11 — yeşil «CANLI» rozeti hiç veri yokken («Sensör verisi bekleniyor…») ve geçmiş bir aralık seçiliyken («Canlıya dön») de
 * yanıyordu: yalnız bağlantıya bakıyordu. Rozet, grafik o anki ölçümü çizerken yanar. GERÇEK: ekran, grafik, `chartModel`.
 */
type Point = { timestamp: number; magneticMt: number; objectTemp: number; olculen?: string[] };
let mockHistory: Record<number, Point[]> = {};
let mockLink = { connectionQuality: "live", telemetryStale: false };
let mockCoils: object[] = [];
let mockStm = "online";
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: mockCoils, stm: mockStm }, sensorHistory: mockHistory, ...mockLink }) }));
jest.mock("@/components/domain/CabinSensorCard", () => ({ CabinSensorCard: () => null }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";

const T = (k: string): string => i18n.t(k as never) as unknown as string;
const coil = (id: number, measuredFields: string[]) => ({ id, connected: true, running: false, magneticMt: 0.3, objectTemp: 30, measuredFields });
const points = (n: number, olculen: string[] = ["magneticMt"], from = 1000): Point[] =>
  Array.from({ length: n }, (_, i) => ({ timestamp: from + i, magneticMt: 0.3 + i / 100, objectTemp: 30, olculen }));

type Screen = ReturnType<typeof render>;
const measure = (u: Screen) => act(async () => {
  for (const id of ["sensor-chart-magneticMt", "sensor-chart-objectTemp"]) {
    for (const n of u.queryAllByTestId(id)) fireEvent(n, "layout", { nativeEvent: { layout: { width: 700, height: 0 } } });
  }
});
const open = async () => { const u = render(<SensorMonitorScreen />); await measure(u); return u; };
const update = async (u: Screen, history: typeof mockHistory) => { mockHistory = history; u.rerender(<SensorMonitorScreen />); await measure(u); };
const live = (u: Screen) => u.queryAllByText(T("sensor.rozetCanli")).length;
const waiting = (u: Screen) => u.queryAllByText(T("kabuk.grafik.veriBekleniyor")).length;

beforeEach(() => {
  mockStm = "online";
  mockHistory = {};
  mockLink = { connectionQuality: "live", telemetryStale: false };
  mockCoils = [coil(6, ["magneticMt"])];
});

it("KRİTİK SIRA (veri geç gelir): ölçüm yokken ve tek noktada rozet yok; çizgi çizilince yanar, ölçümler silinince söner", async () => {
  const u = await open();
  expect([waiting(u), live(u)]).toEqual([1, 0]);
  await update(u, { 6: points(1) });
  expect([waiting(u), live(u)]).toEqual([1, 0]);
  await update(u, { 6: points(5) });
  expect([waiting(u), live(u)]).toEqual([0, 1]);
  await update(u, {});
  expect([waiting(u), live(u)]).toEqual([1, 0]);
});

it("KRİTİK: geçmişten aralık seçiliyken rozet yok; «Canlıya dön» geri getirir. Son N saniye canlıyı izler → rozet kalır", async () => {
  mockHistory = { 6: points(60) };
  const u = await open();
  expect(live(u)).toBe(1);
  await act(async () => u.UNSAFE_getByType(RealtimeChart).props.onAralikSec(1010, 1030));
  expect([u.queryAllByTestId("zaman-canli").length, live(u)]).toEqual([1, 0]);
  await update(u, { 6: points(70) }); // yeni ölçüm seçili aralığı canlı yapmaz
  expect(live(u)).toBe(0);
  await act(async () => void fireEvent.press(u.getByTestId("zaman-canli")));
  expect(live(u)).toBe(1);
  await act(async () => void fireEvent.press(u.getByTestId("zaman-30")));
  expect(live(u)).toBe(1);
});

it("sensör susunca çizgi ekranda kalır ama rozet söner; yeniden ölçünce yanar", async () => {
  const silent = [...points(5), ...points(3, [], 1005)];
  mockHistory = { 6: silent };
  const u = await open();
  expect([waiting(u), live(u)]).toEqual([0, 0]);
  await update(u, { 6: [...silent, ...points(1, ["magneticMt"], 1008)] });
  expect(live(u)).toBe(1);
});

it("rozet bulunduğu grafiğe bakar: sıcaklık grafiği boşken alan ölçümü onu canlı göstermez", async () => {
  mockCoils = [coil(6, ["magneticMt"]), coil(1, ["objectTemp"])];
  mockHistory = { 6: points(5) };
  const u = await open();
  expect([waiting(u), live(u)]).toEqual([1, 0]);
  await update(u, { 6: points(5), 1: points(5, ["objectTemp"]) });
  expect([waiting(u), live(u)]).toEqual([0, 1]);
});

it("KARŞIT: «Gecikmeli» ve «Bağlantı yok» veri beklenirken de yazar", async () => {
  mockLink = { connectionQuality: "stale", telemetryStale: true };
  expect((await open()).queryAllByText(T("sensor.gecikmeli"))).toHaveLength(1);
  mockLink = { connectionQuality: "offline", telemetryStale: false };
  expect((await open()).queryAllByText(T("sensor.baglantiYok"))).toHaveLength(1);
});

it("KRİTİK SIRA (2.4.5 #35): kart çıkarılınca çizili kalan eski grafik «CANLI» demez, cihazın bağlı olmadığını yazar; kart takılınca «CANLI» döner", async () => {
  mockHistory = { 6: points(5) };
  const u = await open();
  expect(live(u)).toBe(1);
  for (const stm of ["offline", "warning"]) {
    mockStm = stm;
    await update(u, { 6: points(5) });
    expect([stm, live(u), u.queryAllByText(T("kabuk.baglanti.cihazYok")).length]).toEqual([stm, 0, 1]);
  }
  mockStm = "online";
  await update(u, { 6: points(6) });
  expect([live(u), u.queryAllByText(T("kabuk.baglanti.cihazYok")).length]).toEqual([1, 0]);
});
