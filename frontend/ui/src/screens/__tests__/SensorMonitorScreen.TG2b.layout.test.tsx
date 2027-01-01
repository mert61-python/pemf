// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 61, 148) — Sensörler ekranının düzeni:
 *  - Kabin sensörü sağ sütunda ad — değer satırları: alan, seans sürerken konum ve altında "Sensör konumu".
 *  - Grafiğe en çok yer: ekranda tek grafik varsa boyu pencereyle büyür, iki grafikte paylaşılır, telefonda sabit.
 *  - Fareyle sürükleme ipucu yalnız fare varken. Çizilecek bobini kalmayan grafik ekranda boş durmaz.
 */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: jest.fn(async () => null), platformAlert: jest.fn() }));
let mockSnap: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, sensorHistory: {}, connectionQuality: "live", telemetryStale: false }) }));
let mockSize: "sahteTelefon" | "sahteMasaustu" = "sahteMasaustu";
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock")[mockSize]({ height: 1000 }),
}));
let mockTouch = false;
jest.mock("@/utils/touchDevice", () => ({ dokunmatikMi: () => mockTouch }));
type Chart = { field: string; height: number; visibleCoils: Set<number>; name: (id: number) => string };
const mockCharts: Chart[] = [];
jest.mock("@/components/visual/RealtimeChart", () => ({ RealtimeChart: (p: Chart) => { mockCharts.push(p); return null; } }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";

const HINT = "Yakınlaştırmak için grafikte fareyle sürükleyerek bir aralık seçin.";
const coil = (id: number, measuredFields: string[] = []) => ({ id, connected: true, running: false, magneticMt: 0.35, objectTemp: 30, measuredFields });
const CABIN = coil(6, ["magneticMt"]);

async function open(coils: object[], isActive = false) {
  mockSnap = { coils, activeTreatment: { isActive } };
  const u = render(<SensorMonitorScreen />);
  await act(async () => {
    for (const id of ["sensor-chart-magneticMt", "sensor-chart-objectTemp"]) {
      for (const n of u.queryAllByTestId(id)) fireEvent(n, "layout", { nativeEvent: { layout: { width: 700, height: 0 } } });
    }
  });
  return u;
}
const chart = (field: string) => mockCharts.filter((c) => c.field === field).at(-1)!;

beforeEach(() => {
  mockCharts.length = 0;
  mockSize = "sahteMasaustu";
  mockTouch = false;
  mockGet.mockReset().mockResolvedValue(null);
});

it("kabin sensörü: seans yokken yalnız alan; seansta konum satırı ve düğmesi — girilmiş konum 'Konum' sözünü yinelemez", async () => {
  let u = await open([CABIN]);
  const card = () => within(u.getByTestId("kabin-sensoru-karti"));
  expect(card().getByTestId("kabin-sensoru-deger").props.children).toBe("0,35 mT");
  expect([card().queryAllByText("Konum").length, card().queryAllByText("Sensör konumu").length]).toEqual([0, 0]);
  u.unmount();
  mockGet.mockResolvedValue({ aktif: true, konum: { id: 1, zaman_epoch: 1, serbest: false, sol_cm: 27, on_cm: 20, yukseklik_cm: 2.5, not_metni: "" } });
  u = await open([CABIN], true);
  expect(card().getAllByText("Konum")).toHaveLength(1);
  expect(card().getByTestId("kabin-sensoru-konum").props.children).toBe("sol 27 cm · ön 20 cm · yükseklik 2,5 cm");
  await act(async () => void fireEvent.press(card().getByText("Sensör konumu")));
  expect(card().getAllByTestId("sensor-konumu-sol")).toHaveLength(1);
});

it("BG59: çalışan bobinin frekansı virgülden sonrasıyla yazar", async () => {
  const u = await open([{ ...coil(1, ["objectTemp"]), running: true, frequencyHz: 7.83, dutyCycle: 25 }]);
  expect(u.getByText(/^7,83 Hz · /)).toBeTruthy();
});

it("tek grafik pencereyle büyür, iki grafik yeri paylaşır, telefonda sabit", async () => {
  await open([CABIN]);
  expect(chart("magneticMt").height).toBe(420);
  await open([CABIN, coil(1, ["objectTemp"])]);
  expect([chart("magneticMt").height, chart("objectTemp").height]).toEqual([260, 260]);
  mockSize = "sahteTelefon";
  await open([CABIN]);
  expect(chart("magneticMt").height).toBe(190);
});

it("çizgi adları: alanda kanal 6 'Kabin', sıcaklıkta bobinin kendi adı", async () => {
  await open([coil(6, ["magneticMt", "objectTemp"])]);
  expect([chart("magneticMt").name(6), chart("magneticMt").name(8), chart("objectTemp").name(6)]).toEqual(["Kabin", "Bobin 8", "Bobin 6"]);
});

it("kabin çizgisi kapatılınca alan grafiği boş durmaz, kalkar", async () => {
  const u = await open([CABIN, coil(1, ["objectTemp"])]);
  await act(async () => void fireEvent.press(u.getByLabelText("Kabin sensörü grafiğini göster/gizle")));
  expect(["magneticMt", "objectTemp"].map((f) => u.queryAllByTestId(`sensor-chart-${f}`).length)).toEqual([0, 1]);
});

it("süren bobinin frekansı ve duty'si satırın altında, tablonun tam eninde: dar ad sütununda üç satıra bölünmez", async () => {
  const u = await open([{ ...coil(1, ["objectTemp"]), running: true, frequencyHz: 100, dutyCycle: 25 }], true);
  const row = within(u.getByTestId("sensor-serit-1"));
  const line = (text: string) => { let n = row.getByText(text).parent; while (n && (StyleSheet.flatten(n.props.style) as { flexDirection?: string } | undefined)?.flexDirection !== "row" && n.props.testID !== "sensor-serit-1") n = n.parent; return n!.props.testID; };
  expect([line("Bobin 1"), line("100 Hz · Duty %25")]).toEqual([undefined, "sensor-serit-1"]);
});

it("sürükleme ipucu yalnız fare varken", async () => {
  expect((await open([CABIN])).queryAllByText(HINT)).toHaveLength(1);
  mockTouch = true;
  expect((await open([CABIN])).queryAllByText(HINT)).toHaveLength(0);
});
