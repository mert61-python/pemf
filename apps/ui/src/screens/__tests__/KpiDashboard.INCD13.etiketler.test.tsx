// Author: mertaygn, cglrgrkn
/**
 * INC-D-13 (erken inceleme D:G5-M G5M-PLT-5 / PLT-6) — Raporlar "Son 7 gün" grafiği:
 *  (1) ETİKETLER BİRBİRİNE BİNİYOR: punto 12 Inter ile beş karakterli gün etiketi ≈ 37 px; telefon kartında (300–320 px) dilim (W − 64) / 7 ≈ 34–37 px → komşu
 *      tarihler bitişik / üst üste. Dar kartta etiketler SEYRELTİLİR (son gün — bugün — her zaman yazılır); geniş kartta hepsi AYNEN.
 *  (2) SAHTE KALINLIK: ağırlığı dosyasında taşıyan aileye (Inter_600SemiBold) ayrıca fontWeight "600" veriliyordu (web'de sentetik kalınlık;
 *      theme/fonts.ts kuralı: ağırlık font DOSYASIYLA gelir) → fontWeight verilmez.
 * Ölçü modeli SHP-14 d ile AYNI (karakter × 0,62 em × punto; chart-kit merkezi P + i·dilim + 32·oran).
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
  width: number;
  chartConfig: { barPercentage: number; propsForLabels: { fontSize: number; fontWeight?: string; fontFamily?: string } };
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
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";

const P = 64;
const SON7 = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"].map((date, i) => ({ date, count: i + 1 }));

async function ciz(genislik: number): Promise<Cubuk> {
  mockCubuk.length = 0;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 28, completedSessions: 28, stoppedSessions: 0, avgDurationMin: 20, last7Days: [...SON7].reverse(), modeDistribution: { Manuel: 28 },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => { for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: genislik, height: 200 } } }); });
  return mockCubuk[mockCubuk.length - 1];
}

/** Görünen (boş olmayan) komşu etiketlerin arası: merkezler farkı ≥ iki yarım genişlik + 2 px. */
function binenler(c: Cubuk): string[] {
  const n = c.data.labels.length;
  const dilim = (c.width - P) / n;
  const pu = c.chartConfig.propsForLabels.fontSize;
  const gorunen = c.data.labels.map((l, i) => ({ l, i })).filter((x) => x.l !== "");
  const bin: string[] = [];
  for (let k = 1; k < gorunen.length; k++) {
    const a = gorunen[k - 1];
    const b = gorunen[k];
    const gerek = (a.l.length * 0.62 * pu) / 2 + (b.l.length * 0.62 * pu) / 2 + 2;
    if ((b.i - a.i) * dilim < gerek) bin.push(`${a.l}|${b.l}`);
  }
  return bin;
}

it.each([300, 320])("KRITIK INC-D-13: %i px telefon kartında görünen tarihler birbirine BİNMEZ; son gün (bugün) yazılı", async (w) => {
  const c = await ciz(w);
  expect(binenler(c)).toEqual([]);
  expect(c.data.labels[c.data.labels.length - 1]).toBe("21.12"); // SHP-9 c: gün.ay
  expect(c.data.labels.filter((l) => l !== "").length).toBeGreaterThanOrEqual(3); // seyreltme, yok etme değil
});

it("KARŞIT INC-D-13: geniş kartta (600 px) yedi tarihin HEPSİ yazılır", async () => {
  const c = await ciz(600);
  expect(c.data.labels).toEqual(["15.12", "16.12", "17.12", "18.12", "19.12", "20.12", "21.12"]); // SHP-9 c: gün.ay
  expect(binenler(c)).toEqual([]);
});

it("KRITIK INC-D-13: eksen yazısında ağırlık aile adında — ayrıca fontWeight VERİLMEZ (sahte kalınlık yok)", async () => {
  const c = await ciz(600);
  expect(c.chartConfig.propsForLabels.fontFamily).toBe("Inter_600SemiBold");
  expect(c.chartConfig.propsForLabels.fontWeight).toBeUndefined();
});
