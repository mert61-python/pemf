// Author: mertaygn, cglrgrkn
/**
 * SHP-9 (d2) + (e) — Raporlar düzeni: masaüstünde sayılar "3 + 1" diziliyor ve grafikler üç sütunlu ızgarada bir sütunu BOŞ bırakıyordu.
 * Artık beş sayı TEK şeritte (tasarım s. 60); altında son 7 gün ile mod dağılımı iki sütun, boş sütun yok. Telefonda sayılar ikişer.
 * Öteki ekranların ızgarası DEĞİŞMEZ (`sutunSecenekleri` verilmezse eski üst sınır).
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
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => ({ ...require("@/hooks/__tests__/responsiveMock").sahteMasaustu(), layout: "desktop", columns: 3, contentWidth: 1180 }),
}));

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";

const stil = (d: { props: { style?: unknown } }) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;

async function ekran() {
  setWindow(1440);
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 4, completedSessions: 3, stoppedSessions: 1, avgDurationMin: 20,
    last7Days: [{ date: "2026-12-21", count: 1 }], modeDistribution: { Manuel: 4 },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  return u;
}

it("KRITIK SHP-9 d2: masaüstünde beş sayı TEK sırada, eşit payla", async () => {
  const u = await ekran();
  const hucreler = u.getByTestId("report-stats").findAll((n: any) => n.type === View && n.props.accessible);
  expect(hucreler.map((h: any) => h.props.accessibilityLabel)).toEqual(["Toplam seans: 4", "Tamamlanma: %75", "Ort. süre: 20 dk", "Durdurulan / iptal: 1", "Bağlı bobin: 0 / 7"]);
  for (const h of hucreler) expect(stil(h)).toMatchObject({ flexGrow: 1, flexBasis: 0 });
});

it("KRITIK SHP-9 e: son 7 gün solda, mod dağılımı sağ sütunda (boş sütun kalmaz)", async () => {
  const u = await ekran();
  const icinde = (n: any, hedef: any): boolean => { for (let x = n; x; x = x.parent) if (x === hedef) return true; return false; };
  const satir = u.UNSAFE_getAllByType(View).filter((v) => stil(v).flexDirection === "row" && stil(v).alignItems === "flex-start")
    .find((v) => icinde(u.getByTestId("report-days"), v) && icinde(u.getByTestId("report-modes"), v));
  expect(satir).toBeTruthy();
});

it("KRITIK SHP-9 d2: sayı grubu asla '3 + 1' dizilmez — üç sütun sığan genişlikte 2 × 2", async () => {
  const u = render(
    <ResponsiveGrid minItemWidth={220} sutunSecenekleri={[1, 2, 4]}>
      <View /><View /><View /><View />
    </ResponsiveGrid>,
  );
  await act(async () => {
    fireEvent(u.UNSAFE_getAllByType(View).find((v) => typeof v.props.onLayout === "function")!, "layout", {
      nativeEvent: { layout: { width: 820, height: 400 } },
    });
  });
  expect(stil(u.UNSAFE_getAllByType(View).filter((n) => stil(n).flexBasis !== undefined)[0]).flexBasis).toBe("50%");
});

it("KARŞIT: `sutunSecenekleri` verilmeyen ızgara eski üst sınırda (öteki ekranlar değişmez)", async () => {
  const u = render(
    <ResponsiveGrid>
      <View testID="a" /><View testID="b" /><View testID="c" /><View testID="d" />
    </ResponsiveGrid>,
  );
  await act(async () => {
    fireEvent(u.UNSAFE_getAllByType(View).find((v) => typeof v.props.onLayout === "function")!, "layout", {
      nativeEvent: { layout: { width: 1196, height: 400 } },
    });
  });
  expect(stil(u.UNSAFE_getAllByType(View).filter((n) => stil(n).flexBasis !== undefined)[0]).flexBasis).toBe(`${100 / 3}%`);
});
