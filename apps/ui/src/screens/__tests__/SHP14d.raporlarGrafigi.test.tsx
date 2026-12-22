// Author: mertaygn, cglrgrkn
/**
 * SHP-14 d (sahip 21-12 telefon turu) + SHP-9 b (tek kök) — Raporlar "Son 7 gün" grafiği:
 *  (1) SON GÜNÜN TARİHİ KESİK: chart-kit etiket / çubuk merkezini `P + i·dilim + çubuk` koyar (P = sol eksen payı 64, çubuk =
 *      32 × barPercentage). Sabit 0,78 ile kart < ~358 px'te (telefon ~300) son etiketin sağ yarısı SVG dışında kalıyordu. Çubuk oranı
 *      dilime bağlanır: son etiketin sağ kenarı genişliği AŞMAZ; geniş ekranda 0,78 aynen.
 *  (2) SVG YAZISI TIRNAKLI / TELEFONUN KENDİ YAZI TİPİ: SVG <Text> `injectFont`a uğramaz → `propsForLabels` / `propsForTopLabels`
 *      `fontFamily`yi uygulamanın TEK kökünden (theme/fonts.ts `FAMILY_BY_WEIGHT`, `injectFont` üzerinden) alır.
 * SAHTE: apiClient · grafik kitaplığı (aldığı props kaydedilir) · canlı veri / profil bağlamları (KP-4 düzeneği).
 * ⚠️ MUTASYON: oran yeniden sabit 0,78 olursa (telefonda KIRMIZI) ya da aile kalkarsa KIRMIZI.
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
type Cubuk = { width: number; chartConfig: { barPercentage: number; propsForLabels: { fontSize: number; fontFamily?: string }; propsForTopLabels?: { fontFamily?: string } }; data: { labels: string[] } };
const mockCubuk: Cubuk[] = [];
jest.mock("react-native-chart-kit", () => ({
  BarChart: (p: Cubuk) => { mockCubuk.push(p); return null; },
  PieChart: () => null,
}));

import React from "react";
import { Text, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { injectFont } from "@/theme/fonts";

const P = 64; // chart-kit varsayılan sol eksen payı (style.paddingRight verilmedi)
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

/** chart-kit `renderVerticalLabels` geometrisi: i. etiketin merkezi; yarım genişlik ≈ karakter × 0,62 em (rakam / ayraç, Inter). */
function sonEtiketSagKenari(c: Cubuk): number {
  const n = c.data.labels.length;
  const dilim = (c.width - P) / n;
  const merkez = dilim * (n - 1) + P + 32 * c.chartConfig.barPercentage;
  const yarim = (c.data.labels[n - 1].length * 0.62 * c.chartConfig.propsForLabels.fontSize) / 2;
  return merkez + yarim;
}

describe("SHP-14 d — son günün tarihi kesilmez", () => {
  it.each([300, 320, 360])("KRİTİK: %i px kartta son etiket SVG içinde kalır", async (w) => {
    const c = await ciz(w);
    expect(c.width).toBe(w);
    expect(sonEtiketSagKenari(c)).toBeLessThanOrEqual(w);
    expect(c.chartConfig.barPercentage).toBeGreaterThan(0.3); // çubuk yine seçilebilir kalınlıkta
  });

  it("geniş kartta (600 px) çubuk oranı eskisi gibi 0,78 (KP-3 'kalın çubuk' kararı korunur)", async () => {
    const c = await ciz(600);
    expect(c.chartConfig.barPercentage).toBe(0.78);
    expect(sonEtiketSagKenari(c)).toBeLessThanOrEqual(600);
  });
});

describe("SHP-14 d + SHP-9 b — grafik yazıları uygulamanın yazı tipinde (tek kök)", () => {
  it("KRİTİK: eksen etiketleri ve çubuk üstü sayılar fontFamily'yi fonts.ts kökünden alır", async () => {
    const c = await ciz(320);
    const aile = (w: string) => (injectFont(Text, { style: { fontWeight: w } }) as { style: { fontFamily: string } }).style.fontFamily;
    expect(aile("600")).toMatch(/^Inter_/);
    expect(c.chartConfig.propsForLabels.fontFamily).toBe(aile("600"));
    expect(c.chartConfig.propsForTopLabels?.fontFamily).toBe(aile("700"));
  });
});
