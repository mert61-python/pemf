// Author: mertaygn, cglrgrkn
/**
 * INC-D-37 (Y631 · D:G5-S K-d24 — SHP-9'un home.json gerektiren parçaları a2 / d1 / e3) + INC-A-36 (Y658 · D-G5-S DG-2 / PLT-3) — Raporlar:
 *  - a2: "Dur. / Hata" etiketi sunucu sayımıyla (a1, D yaptı: durdurulan + iptal) uyuşmuyordu → "Durdurulan / iptal".
 *  - d1: "Cihaz Oranı" = Bağlı Bobin'in yüzdesi (tekrar) → kart KALKAR.
 *  - INC-A-36: "Anlık cihaz" grubu `sutunSecenekleri=[1, 2, 4]` ama 5 kart → masaüstünde 4 + 1; d1 ile TAM 4 → tek sıra (aynı commit).
 *  - e3: tek mod varken pasta tek renk daire (bilgi yok) → tek satır "<mod> · N seans"; iki + modda pasta AYNEN.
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
const mockPasta: unknown[] = [];
jest.mock("react-native-chart-kit", () => ({ BarChart: () => null, PieChart: (p: unknown) => { mockPasta.push(p); return null; } }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => ({ ...require("@/hooks/__tests__/responsiveMock").sahteMasaustu(), layout: "desktop", columns: 3, contentWidth: 1180 }),
}));

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import i18n from "i18next";

const stil = (d: { props: { style?: unknown } }) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;
let modlar: Record<string, number> = { Manuel: 4 };

async function ekran() {
  mockPasta.length = 0;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 4, completedSessions: 3, stoppedSessions: 1, avgDurationMin: 20,
    last7Days: [{ date: "2026-12-21", count: 1 }], modeDistribution: modlar,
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
const hucre = (g: any) => stil(g.findAll((n: any) => n.type === View && stil(n).flexBasis !== undefined)[0]).flexBasis;
const kartSayisi = (g: any) => React.Children.toArray(g.props.children).filter(Boolean).length;

beforeEach(() => {
  modlar = { Manuel: 4 };
});

describe("INC-A-36 + INC-D-37 d1 — Anlık cihaz grubu TAM 4 kart, tek sıra; Cihaz Oranı YOK", () => {
  it("KRİTİK: ikinci sayı grubu (Anlık cihaz) 4 kart · masaüstünde %25 hücre · 'Cihaz Oranı' çizilmez", async () => {
    const { u, izgaralar } = await ekran();
    const gruplar = izgaralar.filter((g) => g.props.minItemWidth !== 300);
    expect(gruplar).toHaveLength(2);
    expect(kartSayisi(gruplar[0])).toBe(4);
    expect(kartSayisi(gruplar[1])).toBe(4);
    expect(hucre(gruplar[1])).toBe("25%");
    expect(u.queryByText("Cihaz Oranı", { includeHiddenElements: true })).toBeNull();
  });
});

describe("INC-D-37 a2 — etiket sunucu sayımıyla aynı şeyi söyler", () => {
  it("KRİTİK: 'Durdurulan / iptal' (TR) · 'Dur. / Hata' YOK; EN eşdeğeri", async () => {
    const { u } = await ekran();
    expect(u.queryByText("Durdurulan / iptal", { includeHiddenElements: true })).not.toBeNull();
    expect(u.queryByText("Dur. / Hata", { includeHiddenElements: true })).toBeNull();
    expect(i18n.getFixedT("en")("ana.kpi.durdurulanIptal")).toBe("Stopped / cancelled");
  });
});

describe("INC-D-37 e3 — tek modda pasta yerine tek satır", () => {
  it("KRİTİK: tek mod → pasta ÇİZİLMEZ, 'Manuel · 4 seans' satırı", async () => {
    const { u } = await ekran();
    expect(mockPasta).toHaveLength(0);
    expect(u.queryByTestId("kpi-tek-mod")).not.toBeNull();
    expect(u.getByTestId("kpi-tek-mod").props.children).toBe("Manuel · 4 seans");
  });
  it("KARŞIT: iki mod → pasta AYNEN, tek satır YOK", async () => {
    modlar = { Manuel: 3, Otomatik: 1 };
    const { u } = await ekran();
    expect(mockPasta.length).toBeGreaterThan(0);
    expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
  });
  it("KARŞIT: hiç mod yok → 'veri yok' pastası AYNEN (tek satır değil)", async () => {
    modlar = {};
    const { u } = await ekran();
    expect(mockPasta.length).toBeGreaterThan(0);
    expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
  });
});
