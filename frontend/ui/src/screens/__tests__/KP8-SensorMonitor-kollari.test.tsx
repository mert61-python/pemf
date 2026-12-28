/**
 * KP-8 · SensorMonitorScreen kalan dallar (KP3-SensorMonitor-kollari düzeneği — canlı veri bağlamı girdi, grafik sahte):
 *  - Telemetri BAYATSA rozet "gecikmeli", bağlantı YOKSA "bağlantı yok" der (CANLI demez) ve uyarı tonunda çizilir.
 *  - Tabloda ölçülen sıcaklık °C ile; 45 °C üstü KIRMIZI. Küçük çizgi yalnız ölçülmüş noktalardan, telefonda çizilmez.
 *  - Alan sensörü ayarı doğrulanamadıysa değer yerine NEDEN metni.
 */
let mockSnap: { coils?: Record<string, unknown>[] } = { coils: [] };
let mockTelefon = false;
let mockBayat = false;
let mockKopuk = false;
let mockGecmis: Record<number, unknown[]> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, sensorHistory: mockGecmis, connectionQuality: mockKopuk ? "offline" : mockBayat ? "stale" : "live", telemetryStale: mockBayat }),
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock")[mockTelefon ? "sahteTelefon" : "sahteMasaustu"](),
}));
jest.mock("@/components/visual/RealtimeChart", () => ({ RealtimeChart: () => null }));

import React from "react";
import { StyleSheet } from "react-native";
import { Polyline } from "react-native-svg";
import { render } from "@testing-library/react-native";
import i18n from "i18next";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";
import { colors } from "@/theme/tokens";
import { alanDogrulanamadiMetni } from "@/utils/olculenAlan";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const bobin = (id: number, ek: Record<string, unknown> = {}) => ({
  id, connected: true, running: false, magneticMt: 0, objectTemp: 0, currentA: 0, frequencyHz: 0, ...ek,
});

beforeEach(() => { mockBayat = false; mockKopuk = false; mockGecmis = {}; mockTelefon = false; });

it("telemetri bayatsa rozet 'gecikmeli' (CANLI değil), sarı ton", () => {
  mockBayat = true;
  mockSnap = { coils: [bobin(6, { measuredFields: ["magneticMt"] })] };
  const u = render(<SensorMonitorScreen />);
  const rozet = u.getByText(T("sensor.gecikmeli"));
  expect(StyleSheet.flatten(rozet.props.style).color).toBe(colors.warn);
  expect(u.queryByText(T("sensor.rozetCanli"))).toBeNull();
});

it("kabin sensörünün alanı kendi panelinde, ölçülen 45 °C üstü kırmızı; doğrulanamayan alan yerine nedeni", () => {
  mockSnap = {
    coils: [
      bobin(6, { magneticMt: 1.842, objectTemp: 50, measuredFields: ["magneticMt", "objectTemp"] }),
      bobin(7, { magneticMt: 9.9, measuredFields: ["magneticMt"], alanDogrulanamadi: true }),
    ],
  };
  const u = render(<SensorMonitorScreen />);
  // Y306 (madde 6): MLX alanı bobin 6 kartında DEĞİL — ayrı kabin sensörü kartında (ondalık dile göre).
  expect(u.getByTestId("kabin-sensoru-deger").props.children).toBe("1,84 mT");
  expect(u.queryByText("1.84 mT")).toBeNull();
  expect(u.queryAllByText(T("sensor.alanSonda"))).toHaveLength(1); // kabin sensörünün satırı
  const sicak = u.getByText("50,0 °C");
  expect(StyleSheet.flatten(sicak.props.style).color).toBe(colors.dangerText);
  expect(u.queryAllByText(/9,90 mT/)).toHaveLength(0);
  expect(u.getByText(alanDogrulanamadiMetni())).toBeTruthy();
});

it("bağlantı yokken rozet 'bağlantı yok' der, hata tonunda; eski ölçümler ekranda kalır", () => {
  mockKopuk = true;
  mockSnap = { coils: [bobin(6, { connected: false, measuredFields: ["magneticMt"] })] };
  mockGecmis = { 6: [{ timestamp: 1, magneticMt: 1, objectTemp: 0 }] };
  const u = render(<SensorMonitorScreen />);
  expect(StyleSheet.flatten(u.getByText(T("sensor.baglantiYok")).props.style).color).toBe(colors.dangerText);
  expect(u.queryAllByTestId("sensor-cihaz-yok")).toHaveLength(0);
});

describe("tablodaki küçük sıcaklık çizgisi", () => {
  const nokta = (objectTemp: number, olculen = ["objectTemp"]) => ({ timestamp: 1, magneticMt: 0, objectTemp, olculen });
  const kur = (gecmis: unknown[]) => {
    mockSnap = { coils: [bobin(1, { objectTemp: 30, measuredFields: ["objectTemp"] })] };
    mockGecmis = { 1: gecmis };
    return render(<SensorMonitorScreen />);
  };

  it("yalnız ölçülmüş noktalardan çizilir (0'a düşen sahte çukur yok), son değer yanında yazar", () => {
    const u = kur([nokta(30), nokta(0, []), nokta(32), nokta(34)]);
    expect(String(u.UNSAFE_getAllByType(Polyline)[0].props.points).split(" ")).toHaveLength(3);
    expect(u.getAllByText("34,0 °C")).toHaveLength(1);
  });

  it("tek ölçümden çizgi olmaz; telefonda hiç çizilmez", () => {
    expect(kur([nokta(30)]).UNSAFE_queryAllByType(Polyline)).toHaveLength(0);
    mockTelefon = true;
    expect(kur([nokta(30), nokta(31)]).UNSAFE_queryAllByType(Polyline)).toHaveLength(0);
  });
});
