// Author: mertaygn, cglrgrkn
/**
 * INC-D-37 (Y631 · D:G5-S K-d24 — SHP-9'un home.json gerektiren parçaları a2 / d1 / e3) + INC-A-36 (Y658 · D-G5-S DG-2 / PLT-3) — Raporlar:
 *  - a2: "Dur. / Hata" etiketi sunucu sayımıyla (a1, D yaptı: durdurulan + iptal) uyuşmuyordu → "Durdurulan / iptal".
 *  - d1: "Cihaz Oranı" = Bağlı Bobin'in yüzdesi (tekrar) → YOK.
 *  - INC-A-36: anlık değerler ikinci bir kart sırası açmaz: bağlı bobin sayı şeridinin son hücresi, ötekiler bobin tablosunda (tasarım s. 60).
 *  - LISTE 50: ölçüm yokken "ölçüm yok" yazan iki büyük kart yerine tek satır; ölçüm varken ortalamalar değeriyle.
 *  - e3: tek mod varken dağılım çizimi bilgi taşımaz → tek satır "<mod> · N seans"; iki + modda çubuklar.
 */
const mockApiGet = jest.fn();
let mockBobinler: unknown[] = [];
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
    snapshot: { gateway: "online", mqtt: "online", stm: "online", coils: mockBobinler, notifications: [], system: {},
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
import { View } from "react-native";
import { act, render } from "@testing-library/react-native";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import i18n from "i18next";

let modlar: Record<string, number> = { Manuel: 4 };
let toplam = 4;

async function ekran() {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: toplam, completedSessions: 3, stoppedSessions: 1, avgDurationMin: 20,
    last7Days: [{ date: "2026-12-21", count: 1 }], modeDistribution: modlar,
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  return u;
}

beforeEach(() => {
  modlar = { Manuel: 4 };
  toplam = 4;
  mockBobinler = [];
});

describe("INC-A-36 + INC-D-37 d1 + LISTE 50 — anlık değerler", () => {
  it("KRİTİK: tek sayı şeridi, sonuncusu bağlı bobin; 'Cihaz Oranı' ve 'ölçüm yok' kartı çizilmez, bilgi tek satır", async () => {
    const u = await ekran();
    const sayilar = u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible && /^[^:]+: /.test(String(v.props.accessibilityLabel)) && !/\d{4}: /.test(String(v.props.accessibilityLabel)));
    expect(sayilar).toHaveLength(5);
    expect(sayilar[4].props.accessibilityLabel).toBe("Bağlı bobin: 0 / 7");
    expect(u.queryByText("Cihaz Oranı", { includeHiddenElements: true })).toBeNull();
    expect(u.queryByText("ölçüm yok")).toBeNull();
    expect(u.getByText("Sıcaklık ve alan ölçümü yok: bobin çalışmıyor ya da sensör takılı değil.")).toBeTruthy();
  });
  it("KARŞIT: bir değer ölçülüyorsa ortalamalar yazar, ölçülmeyeni 'ölçüm yok' der; tek satırlık not kalkar", async () => {
    mockBobinler = [{ id: 1, connected: true, running: false, objectTemp: 33.4, magneticMt: 0, currentA: 0, frequencyHz: 0, measuredFields: ["objectTemp"] }];
    const u = await ekran();
    expect(u.getByText("Ort. Sıcaklık (1 bobin)")).toBeTruthy();
    expect(u.getAllByText("33,4 °C")).toHaveLength(2); // ortalama ve bobinin satırı
    expect(u.getByText("Ort. Manyetik")).toBeTruthy();
    expect(u.getByText("ölçüm yok")).toBeTruthy();
    expect(u.queryByTestId("report-no-reading")).toBeNull();
  });
});

describe("INC-D-37 a2 — etiket sunucu sayımıyla aynı şeyi söyler", () => {
  it("KRİTİK: 'Durdurulan / iptal' (TR) · 'Dur. / Hata' YOK; EN eşdeğeri", async () => {
    const u = await ekran();
    expect(u.getByText("Durdurulan / iptal")).toBeTruthy();
    expect(u.queryByText(/Dur\. \/ Hata/i, { includeHiddenElements: true })).toBeNull();
    expect(i18n.getFixedT("en")("ana.kpi.durdurulanIptal")).toBe("Stopped / canceled");
  });
});

describe("INC-D-37 e3 — tek modda çizim yerine tek satır", () => {
  it("KRİTİK: tek mod → çubuk ÇİZİLMEZ, 'Manuel · 4 seans' satırı", async () => {
    const u = await ekran();
    expect(u.queryByTestId("report-mode-bar-0")).toBeNull();
    expect(u.getByTestId("kpi-tek-mod").props.children).toBe("Manuel · 4 seans");
  });
  it("KARŞIT: iki mod → iki çubuk, tek satır YOK", async () => {
    modlar = { Manuel: 3, Otomatik: 1 };
    const u = await ekran();
    expect(u.getByTestId("report-mode-bar-1")).toBeTruthy();
    expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
  });
  it("KARŞIT: hiç mod yok → seans da yoksa 'Henüz seans yok', seans varsa 'Veri Yok' (olmayan bilgi 'seans yok' diye okunmaz)", async () => {
    modlar = {};
    toplam = 0;
    let u = await ekran();
    expect(u.getByText("Henüz seans yok; ilk seanstan sonra burada görünür.")).toBeTruthy();
    expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
    u.unmount();
    toplam = 4;
    u = await ekran();
    expect(u.getByText("Veri Yok")).toBeTruthy();
    expect(u.queryByText(/Henüz seans yok/)).toBeNull();
  });
});
