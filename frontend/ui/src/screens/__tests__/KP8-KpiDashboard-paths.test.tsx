/**
 * KP-8 · src/screens/KpiDashboardScreen.tsx kalan dalları — her test bir DAVRANIŞ iddiası (KP3-KpiDashboard-paths düzeneği):
 *  - Ekran söküldükten sonra gelen KPI özeti / geçmiş istatistiği durum yazmaz; söküm sonrası yedek uca (istatistik) GİDİLMEZ.
 *  - Geçmiş istatistiği alanları hiç göndermezse sayılar 0, tamamlanma oranı "—" (sıfıra bölme yok), ortalama 0 dk.
 *  - Son 7 gün: tarih yoksa "—", kısa dizge aynen, tiresiz uzun dizge 5. karakterden; sayısız adet 0 (grafik bozulmaz);
 *    mod dağılımında sayısız adet 0.
 *  - Canlı veri bayatsa uyarı (alert) çıkar ve anlık değerler soluklaşır; bobin listesi hiç gelmezse 0 / 7 (STM yuvaları).
 *  - Bobin tablosu: bağlı olmayan satır soluk, ÖLÇÜLEN 45 °C üstü kırmızı, çalışan bobinin frekansı durumunda.
 *  - "Anlık Güç" göstergesi açılırsa (A-64 / Y154 bayrağı — sahada KAPALI) yalnız güvenilir + ölçülmüş akım sayılır; W sütunu
 *    güvenilmez / sıfır akımda "—".
 *  - `hesaplaOrtSicaklik` liste yerine boş değer alırsa "ölçüm yok" (çökmez).
 * SAHTE: apiClient (ağ sınırı) · canlı veri / profil bağlamları; bayrak testte açılıp
 *   `finally`de geri kapatılır (modül dışa aktarımı ekranda her çizimde okunur).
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

import React from "react";
import { StyleSheet, View } from "react-native";
import { act, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { KpiDashboardScreen, hesaplaOrtSicaklik } from "@/screens/KpiDashboardScreen";
import { colors } from "@/theme/tokens";
import * as bobinGucu from "@/utils/coilPower";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const BOS_SEANS = { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
const anlik = (coils?: unknown[], ek: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "online", stm: "online", notifications: [], system: {}, activeTreatment: BOS_SEANS,
  ...(coils === undefined ? {} : { coils }), ...ek,
});
const bobin = (id: number, ek: Record<string, unknown> = {}) => ({
  id, connected: true, running: false, magneticMt: 0, objectTemp: 0, currentA: 0, frequencyHz: 10, ...ek,
});
const ertele = <V,>() => {
  let coz!: (v: V) => void;
  const p = new Promise<V>((r) => { coz = r; });
  return { p, coz };
};
const renk = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) as { color?: string }).color;

beforeEach(async () => {
  mockApiGet.mockReset();
  setWindow(1280); // sayı şeridi, tablo ve yan sütun birlikte görünür
  mockCanli.snapshot = anlik([]);
  mockCanli.connectionQuality = "live";
  mockCanli.sensorHistory = {};
  await act(async () => { await i18n.changeLanguage("tr"); });
});

it("söküldükten sonra gelen KPI özeti durum yazmaz ve yedek istatistik ucu ÇAĞRILMAZ", async () => {
  const ozet = ertele<null>();
  mockApiGet.mockImplementation((yol: string) => (yol === "/kpi/summary" ? ozet.p : Promise.resolve({ total_sessions: 3 })));
  const hata = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    const u = render(<KpiDashboardScreen />);
    u.unmount();
    await act(async () => { ozet.coz(null); });
    expect(mockApiGet.mock.calls.map((c) => c[0])).toEqual(["/kpi/summary"]);
    expect(hata).not.toHaveBeenCalled();
  } finally {
    hata.mockRestore();
  }
});

it("söküldükten sonra gelen geçmiş istatistiği durum yazmaz (hata yok)", async () => {
  const ist = ertele<Record<string, unknown>>();
  mockApiGet.mockImplementation((yol: string) => (yol === "/kpi/summary" ? Promise.resolve(null) : ist.p));
  const hata = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    const u = render(<KpiDashboardScreen />);
    await act(async () => {});
    expect(mockApiGet.mock.calls.map((c) => c[0])).toEqual(["/kpi/summary", "/history/statistics"]);
    u.unmount();
    await act(async () => { ist.coz({ total_sessions: 9, completed_sessions: 9 }); });
    expect(hata).not.toHaveBeenCalled();
  } finally {
    hata.mockRestore();
  }
});

it("geçmiş istatistiği alanları göndermezse sayılar 0, tamamlanma oranı ve ortalama '—' (2.4.5 göz T3-17)", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/history/statistics" ? {} : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  await act(async () => {});
  expect(u.getByLabelText(`${T("hasta.sozluk.klinikEkran.raporToplam")}: 0`)).toBeTruthy();
  expect(u.getByLabelText(`${T("ana.kpi.tamamlanmaOrani")}: —`)).toBeTruthy();
  expect(u.getByLabelText(`${T("ana.kpi.ortSure")}: —`)).toBeTruthy();
});

it("7 gün: tarihsiz '—', kısa dizge aynen, tiresiz uzun dizge 5. karakterden; sayısız adet 0 · mod sayısı sayısızsa 0", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 4, completedSessions: 4, stoppedSessions: 0, avgDurationMin: 10,
    last7Days: [{ count: 1 }, { date: "", count: 2 }, { date: "abc", count: "x" }, { date: "2026/11/07", count: null }],
    modeDistribution: { Manuel: "çok" },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const gunler = u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible).map((v) => String(v.props.accessibilityLabel)).filter((e) => / seans$/.test(e));
  // en eski SOLDA (sunucu yeniden eskiye gönderir)
  expect(gunler).toEqual(["11/07: 0 seans", "abc: 0 seans", "—: 2 seans", "—: 1 seans"]);
  // INC-D-37 e3: tek modda çubuk yok — tek satır; sayısız adet yine 0
  expect(u.getByTestId("kpi-tek-mod").props.children).toBe("Manuel · 0 seans");
});

// INC-A-56 (3) (Y701 · R4a16-TD-4): "mod sayısı sayısızsa 0" iddiası iki ya da daha çok modda da ölçülür.
it("iki ya da daha çok modda: sayısız / boş adet 0 (NaN çubuk çizilmez), sayısal adet aynen", async () => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 5, completedSessions: 5, stoppedSessions: 0, avgDurationMin: 10, last7Days: [],
    modeDistribution: { Manuel: "çok", Otomatik: 5, "AI Pro": null },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  expect(u.queryByTestId("kpi-tek-mod")).toBeNull();
  expect(u.getByText("Otomatik 5 seans · Manuel 0 seans · AI Pro 0 seans")).toBeTruthy();
  expect([0, 1, 2].map((i) => (StyleSheet.flatten(u.getByTestId(`report-mode-bar-${i}`).props.style) as { width?: string }).width)).toEqual(["100%", "0%", "0%"]);
});

it("canlı veri bayatsa uyarı çıkar ve anlık değer soluklaşır; bobin listesi hiç gelmezse 0 / 7 (STM yuvaları)", async () => {
  mockApiGet.mockResolvedValue(null);
  mockCanli.snapshot = anlik(undefined);
  mockCanli.connectionQuality = "reconnecting";
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  expect(u.getByText(T("ana.kpi.bayatUyari"))).toBeTruthy();
  expect(u.getByTestId("report-stale").props.accessibilityRole).toBe("alert");
  expect(u.getByLabelText(`${T("ana.kpi.bagliBobin")}: 0 / 7`)).toBeTruthy();
  expect(renk(u.getByText("0 / 7"))).toBe(colors.textTertiary);
  u.unmount();
  mockCanli.connectionQuality = "live";
  const canli = render(<KpiDashboardScreen />);
  await act(async () => {});
  expect(canli.queryByTestId("report-stale")).toBeNull();
  expect(renk(canli.getByText("0 / 7"))).toBe(colors.text);
});

it("bobin tablosu: bağlı olmayan satır soluk, ölçülen 45 °C üstü kırmızı, çalışanın frekansı durumunda", async () => {
  mockApiGet.mockResolvedValue(null);
  mockCanli.snapshot = anlik([
    bobin(1, { objectTemp: 50, measuredFields: ["objectTemp"], frequencyHz: 0 }),
    bobin(2, { connected: false, objectTemp: 30, measuredFields: ["objectTemp"] }),
    bobin(3, { running: true, frequencyHz: 10 }),
  ]);
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const satir = (id: number) => within(u.getByTestId(`report-coil-${id}`));
  expect(renk(satir(1).getByText("50,0 °C"))).toBe(colors.dangerText);
  expect(renk(satir(2).getByText("30,0 °C"))).toBe(colors.textTertiary);
  expect(u.getByText("çalışıyor · 10 Hz")).toBeTruthy();
  expect(u.getByText("hazır")).toBeTruthy();
});

it("'Anlık Güç' açılırsa yalnız güvenilir + ölçülmüş akım sayılır; W sütunu güvenilmez / sıfır akımda '—'", async () => {
  const bg = bobinGucu as unknown as { ANLIK_GUC_GORUNUR: boolean };
  bg.ANLIK_GUC_GORUNUR = true;
  try {
    expect(bobinGucu.ANLIK_GUC_GORUNUR).toBe(true); // açılabildi (aksi hâlde test hiçbir şey sınamaz)
    mockApiGet.mockResolvedValue(null);
    mockCanli.snapshot = anlik([
      bobin(1, { running: true, currentA: 1, measuredFields: ["currentA"] }),
      bobin(2, { running: true, currentA: 2, akimGuvenilmez: true, measuredFields: ["currentA"] }),
      bobin(3, { running: true, currentA: 3, measuredFields: [] }),
      bobin(4, { running: true, currentA: 0, measuredFields: ["currentA"] }),
    ]);
    const u = render(<KpiDashboardScreen />);
    await act(async () => {});
    // 1 A × 1 A × 8,9 Ω = 8,9 W — 2 (güvenilmez) ve 3 (ölçülmemiş) sayılmaz.
    expect(u.getByText("8,9 W")).toBeTruthy();
    const guc = (id: number) => u.getByTestId(`report-coil-${id}`).findAll((n: any) => typeof n.type === "string" && /^Anlık Güç: /.test(String(n.props.accessibilityLabel))).map((n: any) => n.props.accessibilityLabel);
    expect([1, 2, 3, 4].map((id) => guc(id)[0])).toEqual(["Anlık Güç: 8,90 W", "Anlık Güç: —", "Anlık Güç: —", "Anlık Güç: —"]);
  } finally {
    setWindow(750, 1334, 2);
    bg.ANLIK_GUC_GORUNUR = false;
  }
});

it("hesaplaOrtSicaklik liste yerine boş değer alırsa 'ölçüm yok' (çökmez)", () => {
  expect(hesaplaOrtSicaklik(null as unknown as [])).toEqual({ olcumVar: false, deger: 0, olcenSayisi: 0 });
});

it.each([[0.4, "24 sn"], [0.21, "12 sn"], [0.1833, "11 sn"], [0.99, "59 sn"], [0, "< 1 dk"], [1, "1 dk"], [2.6, "3 dk"]])("KRİTİK (2.4.5 #19): ortalama %s dakika → %s; seans varken \"0 dk\" yazmaz", async (avgDurationMin, text) => {
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? { totalSessions: 3, completedSessions: 3, stoppedSessions: 0, avgDurationMin, last7Days: [], modeDistribution: {} } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  expect(u.getByLabelText(`${T("ana.kpi.ortSure")}: ${text}`)).toBeTruthy();
});
