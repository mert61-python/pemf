// Author: mertaygn, cglrgrkn
/**
 * SHP-9 (d2) + (e) — Raporlar ızgarası: masaüstünde (layout "desktop", columns 3) dört sayı kartlık iki grup "3 + 1" diziliyordu
 * (ResponsiveGrid üst sınırı max(columns, 2) = 3) ve iki grafik üç sütunlu ızgarada üçüncü sütunu BOŞ bırakıyordu. Artık sayı grupları
 * sığdığında DÖRT sütun, grafikler İKİ sütun (yan yana tam genişlik) ve grafik kartları aynı satırda AYNI yükseklikte (hücreyi doldurur).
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
jest.mock("react-native-chart-kit", () => ({ BarChart: () => null, PieChart: () => null }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => ({ ...require("@/hooks/__tests__/responsiveMock").sahteMasaustu(), layout: "desktop", columns: 3, contentWidth: 1180 }),
}));

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";

const stil = (d: { props: { style?: unknown } }) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;

async function ekran() {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 4, completedSessions: 3, stoppedSessions: 1, avgDurationMin: 20,
    last7Days: [{ date: "2026-12-21", count: 1 }], modeDistribution: { Manuel: 4 },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const izgaralar = u.UNSAFE_getAllByType(ResponsiveGrid);
  await act(async () => {
    for (const k of u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function")) {
      fireEvent(k, "layout", { nativeEvent: { layout: { width: 1196, height: 400 } } });
    }
  });
  return { u, izgaralar };
}
/** Izgaranın hücre genişliği (flexBasis) — ilk çocuk hücresi. */
const hucre = (g: any) => stil(g.findAll((n: any) => n.type === View && stil(n).flexBasis !== undefined)[0]).flexBasis;

it("KRITIK SHP-9 d2: masaüstünde sayı kartları DÖRT sütun (3 + 1 değil)", async () => {
  const { izgaralar } = await ekran();
  const sayiGrubu = izgaralar.find((g) => g.props.minItemWidth !== 300)!;
  expect(hucre(sayiGrubu)).toBe("25%");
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

it("KRITIK SHP-9 e: iki grafik İKİ sütun (üçüncü sütun boş kalmaz) ve kartlar hücreyi doldurur (aynı yükseklik)", async () => {
  const { u, izgaralar } = await ekran();
  const grafik = izgaralar.find((g) => g.props.minItemWidth === 300)!;
  expect(hucre(grafik)).toBe("50%");
  const baslik = u.getByText(/Son 7 Gün|Son 7 gün/);
  let kart: any = baslik.parent;
  while (kart && stil(kart).overflow !== "hidden") kart = kart.parent; // chartCard (overflow hidden)
  expect(stil(kart).flexGrow).toBe(1);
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
