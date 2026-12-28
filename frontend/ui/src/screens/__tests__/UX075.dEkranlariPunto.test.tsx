// Author: mertaygn, cglrgrkn
/**
 * UX-075 (Y562) — "en küçük yazı 12 px": belirteç tabanı (`typography.small / caption`, 1c19b7ef) yetmez; D'nin G5-M ekranlarında SABİT
 * küçük punto kalmıştı: Sensörler "gezici sonda" rozeti 9 px, bobin kartı etiketleri rf(11); Raporlar bobin tablosu başlığı ve grafik
 * etiketleri rf(11) (320 px telefonda 10). Hepsi `typography.small` (≥ 12, ölçekle aşağı inmez).
 * Ölçü: ekranın çizdiği HER <Text>'in düzleştirilmiş punto'su ≥ 12 + grafik etiketi ≥ 12. Öteki şeritlerin dosyaları (SurusKipiSecici
 * "BİP" 9 px, AiProPanel / AiReviewControls / AiSpecApprovalModal rf(10)) raporda [KOORDİNATÖR].
 * ⚠️ MUTASYON: sabit punto geri gelirse KIRMIZI.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockCanli: { snapshot: Record<string, unknown>; connectionQuality: string; sensorHistory: Record<number, unknown[]> } = {
  snapshot: {},
  connectionQuality: "live",
  sensorHistory: {},
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockCanli.snapshot,
    wsConnected: true, connectionQuality: mockCanli.connectionQuality, haveRealData: true, telemetryStale: false,
    sensorHistory: mockCanli.sensorHistory,
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
const mockCubuk: { chartConfig: { propsForLabels: { fontSize: number } } }[] = [];
const mockPasta: { data: { name: string; population: number }[] }[] = [];
jest.mock("react-native-chart-kit", () => ({
  BarChart: (p: { chartConfig: { propsForLabels: { fontSize: number } } }) => { mockCubuk.push(p); return null; },
  PieChart: (p: { data: { name: string; population: number }[] }) => { mockPasta.push(p); return null; },
}));

jest.mock("@/components/visual/RealtimeChart", () => ({ RealtimeChart: () => null }));
// 320 px telefon: ölçek 0,85 → `rf` yumuşak ölçeği 0,895 (tokens.ts formülü). Ekranların DOĞRUDAN `rf(n)` çağrıları bu ölçekte
// çizilir; belirteçler (`typography.*`) gerçek modülde hesaplanır (tabanları kendi içinde) — sabit küçük punto böylece görünür.
jest.mock("@/theme/tokens", () => {
  const gercek = jest.requireActual("@/theme/tokens");
  return { ...gercek, rf: (n: number) => Math.round(n * (1 + (0.85 - 1) * 0.7)) };
});

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";

const olc = async (u: ReturnType<typeof render>) => {
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => { for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 320, height: 200 } } }); });
};
/** D'nin DIŞINDAKİ bileşen alt ağaçları (KabinSensoruKarti tablo dışı — punto'su raporda [KOORDİNATÖR]). */
const DIS_ALT_AGAC = new Set(["kabin-sensoru-karti"]);
function disAgacta(n: { parent: unknown; props: { testID?: string } }): boolean {
  for (let d: any = n; d; d = d.parent) if (DIS_ALT_AGAC.has(d.props?.testID)) return true;
  return false;
}
/** Ekrandaki (D'nin çizdiği) en küçük punto ve onu taşıyan metin. */
function enKucuk(u: ReturnType<typeof render>): { punto: number; metin: string } {
  let sonuc = { punto: Infinity, metin: "" };
  for (const n of u.UNSAFE_getAllByType(Text).filter((x) => !disAgacta(x as never))) {
    const p = (StyleSheet.flatten(n.props.style) as { fontSize?: number } | undefined)?.fontSize;
    if (typeof p === "number" && p < sonuc.punto) sonuc = { punto: p, metin: String(n.props.children) };
  }
  return sonuc;
}
const ANLIK = (coils: unknown[]) => ({
  gateway: "online", mqtt: "online", stm: "online", notifications: [], system: {}, coils,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
});

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue(null);
  mockCubuk.length = 0;
});

it("KRİTİK: Sensörler (ölçen bobinin satır altı yazısı dahil) en küçük yazı ≥ 12", async () => {
  mockCanli.snapshot = ANLIK([
    { id: 6, connected: true, running: true, frequencyHz: 50, dutyCycle: 25, measuredFields: ["magneticMt"], magneticMt: 1.2 },
    { id: 8, connected: true, running: false, frequencyHz: 0, measuredFields: ["magneticMt", "objectTemp"], magneticMt: 0.4, objectTemp: 31 },
  ]);
  const u = render(<SensorMonitorScreen />);
  await olc(u);
  expect(u.queryAllByText(/Alan \(sonda\) 0,40 mT/).length).toBeGreaterThan(0); // aparat: satır altı yazısı çizildi
  const k = enKucuk(u);
  expect({ ...k, punto: k.punto >= 12 }).toEqual({ ...k, punto: true });
});

it("KRİTİK: Raporlar (bobin tablosu başlığı dahil) en küçük yazı ≥ 12; grafik etiketi ≥ 12", async () => {
  mockCanli.snapshot = ANLIK([{ id: 1, connected: true, running: false, magneticMt: 0, objectTemp: 30, currentA: 0, frequencyHz: 10, measuredFields: ["objectTemp"] }]);
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 3, completedSessions: 3, stoppedSessions: 0, avgDurationMin: 20,
    last7Days: [{ date: "2026-12-21", count: 3 }], modeDistribution: { Manuel: 2, Otomatik: 1 }, // iki mod: pasta + lejant ölçülür (tek modda pasta yok — INC-D-37 e3)
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  await olc(u);
  expect(u.queryAllByText("mT").length).toBeGreaterThan(0); // aparat: bobin tablosu çizildi
  const k = enKucuk(u);
  expect({ ...k, punto: k.punto >= 12 }).toEqual({ ...k, punto: true });
  expect(mockCubuk[mockCubuk.length - 1].chartConfig.propsForLabels.fontSize).toBeGreaterThanOrEqual(12);
  expect((mockPasta[mockPasta.length - 1].data[0] as unknown as { legendFontSize: number }).legendFontSize).toBeGreaterThanOrEqual(12);
});
