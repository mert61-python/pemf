// Author: mertaygn, cglrgrkn
/**
 * SHP-9 (c) + (e2) — Raporlar "Son 7 gün":
 *  (c) gün etiketi AY-GÜN ("12-15") idi → etkin dilin gün.ay biçimi: TR "15.12", EN (en-GB) "15/12" (tek kaynak `utils/tarihBicimi.gunAyMetni`).
 *  (e2) çubuk üstündeki sayılar soluk mor (chart-kit `color(0.6)`) ve çubuk tepesine / ızgaraya biniyordu → açık renk + üstte boşluk;
 *       SIFIR günlerde sayı YAZILMAZ (taban çizgisinde "0" kalabalığı).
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
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { gateway: "online", mqtt: "online", stm: "online", coils: [], notifications: [], system: {},
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 } },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
type Cubuk = {
  chartConfig: { formatTopBarValue?: (v: number) => string | number; propsForTopLabels?: { fill?: string; dy?: number } };
  data: { labels: string[] };
};
const mockCubuk: Cubuk[] = [];
jest.mock("react-native-chart-kit", () => ({
  BarChart: (p: Cubuk) => { mockCubuk.push(p); return null; },
  PieChart: () => null,
}));

import React from "react";
import { View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { colors } from "@/theme/tokens";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { gunAyMetni } from "@/utils/tarihBicimi";

const depo = { setItem: async () => undefined };
const SON7 = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((date, i) => ({ date, count: i % 3 }));
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function ciz(): Promise<Cubuk> {
  mockCubuk.length = 0;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 7, completedSessions: 7, stoppedSessions: 0, avgDurationMin: 20, last7Days: [...SON7].reverse(), modeDistribution: { Manuel: 7 },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => { for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 200 } } }); });
  return mockCubuk[mockCubuk.length - 1];
}

it("KRITIK SHP-9 c: TR gün etiketi gün.ay ('15.12' … '21.12'), ay-gün DEĞİL", async () => {
  const c = await ciz();
  expect(c.data.labels).toEqual(["15.12", "16.12", "17.12", "18.12", "19.12", "20.12", "21.12"]);
});

it("KRITIK SHP-9 c: EN (en-GB) '15/12'; saniye / ms epoch da aynı biçimde (tek kaynak gunAyMetni)", async () => {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  const c = await ciz();
  expect(c.data.labels[0]).toBe("15/12");
  expect(c.data.labels[6]).toBe("21/12");
  const ms = new Date(2026, 10, 7, 12).getTime();
  expect(gunAyMetni(ms)).toBe("07/11");
  expect(gunAyMetni("2026-11-07")).toBe("07/11");
  expect(gunAyMetni(null)).toBeNull();
  expect(gunAyMetni("abc")).toBeNull();
});

it("KRITIK SHP-9 e2: çubuk üstü sayı AÇIK renk + tepeden boşluk; sıfır günde sayı YAZILMAZ", async () => {
  const c = await ciz();
  expect(c.chartConfig.propsForTopLabels?.fill).toBe(colors.text);
  expect(Number(c.chartConfig.propsForTopLabels?.dy)).toBeLessThan(0);
  const f = c.chartConfig.formatTopBarValue!;
  expect(f(0)).toBe("");
  expect(f(2)).toBe("2");
});

it("SHP-9 c: geçersiz sayısal tarih (NaN epoch) '—' — uydurma gün yazılmaz", async () => {
  mockCubuk.length = 0;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 1, completedSessions: 1, stoppedSessions: 0, avgDurationMin: 20, last7Days: [{ date: Number.NaN, count: 1 }], modeDistribution: {},
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => { for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 200 } } }); });
  expect(mockCubuk[mockCubuk.length - 1].data.labels).toEqual(["—"]);
});
