/**
 * KP-3 C · src/screens/KpiDashboardScreen.tsx kapsanmayan kolları — her test bir DAVRANIŞ iddiası (crashGuards düzeneği):
 *  - KPI özeti alınamazsa geçmiş istatistiğine düşülür; ESKİ alan adı (`average_duration`) da okunur → toplam, tamamlanma oranı ve
 *    ortalama süre (yuvarlanmış) gösterilir.
 *  - Son 7 gün grafiği: tarih saniye-epoch, milisaniye-epoch ya da ISO dizge gelse de gün.ay etiketi olur (en eski solda).
 *  - Mod dağılımı: her mod okunur etiketiyle, yüzdesiyle ve sayısıyla.
 * SAHTE: apiClient (ağ sınırı) · canlı veri / profil bağlamları.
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

import React from "react";
import { View } from "react-native";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const p2 = (x: number) => String(x).padStart(2, "0");
// SHP-9 c: gün etiketi etkin dilin GÜN.AY biçimi (bu test İngilizcede: en-GB "dd/mm"); eskiden ay-gün "MM-DD".
const tamGun = (ms: number) => { const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };

beforeEach(() => {
  mockApiGet.mockReset();
});

it("özet yoksa geçmiş istatistiğine düşülür; eski alan adı (average_duration) da okunur", async () => {
  mockApiGet.mockImplementation(async (yol: string) =>
    yol === "/history/statistics" ? { total_sessions: 12, completed_sessions: 9, average_duration: 17.6 } : null);
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  await act(async () => {});
  expect(u.getByLabelText(`${T("hasta.sozluk.klinikEkran.raporToplam")}: 12`)).toBeTruthy();
  expect(u.getByLabelText(`${T("ana.kpi.tamamlanmaOrani")}: %75`)).toBeTruthy(); // ODD K-8: TR yüzde "%75"
  expect(u.getByLabelText(`${T("ana.kpi.ortSure")}: 18 dk`)).toBeTruthy();
});

it("7 gün: saniye / ms epoch ve ISO aynı biçimde (en eski solda); mod adı okunur etiketle, yüzde ve sayısıyla", async () => {
  // ⚠️ İngilizcede: Türkçede AI Pro hedef etiketi ham kayıt değeriyle AYNI ("Kedi Organ · Mide") → çeviri gözlenemezdi (ölçüldü).
  await act(async () => { await i18n.changeLanguage("en"); });
  const sn = 1_699_000_000;
  mockApiGet.mockImplementation(async (yol: string) => (yol === "/kpi/summary" ? {
    totalSessions: 5, completedSessions: 5, stoppedSessions: 0, avgDurationMin: 20,
    last7Days: [{ date: "2026-11-07", count: 1 }, { date: (sn + 86400) * 1000, count: 2 }, { date: sn, count: 3 }],
    modeDistribution: { Manuel: 3, "AI Pro · Kedi Organ · Mide": 2 },
  } : null));
  const u = render(<KpiDashboardScreen />);
  await act(async () => {});
  const gunler = u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible).map((v) => String(v.props.accessibilityLabel)).filter((e) => /\/20\d\d: /.test(e));
  expect(gunler).toEqual([`${tamGun(sn * 1000)}: 3 sessions`, `${tamGun((sn + 86400) * 1000)}: 2 sessions`, "07/11/2026: 1 session"]);
  const aiPro = `AI Pro · ${T("ai.modul.kediOrgan.ad")} · ${T("ai.organ.ad.mide")}`;
  expect(aiPro).not.toBe("AI Pro · Kedi Organ · Mide"); // gerçekten çevrildi
  expect(u.getByLabelText("Manual: 60%")).toBeTruthy();
  expect(u.getByLabelText(`${aiPro}: 40%`)).toBeTruthy();
  expect(u.getByText(`Manual 3 sessions · ${aiPro} 2 sessions`)).toBeTruthy();
  await act(async () => { await i18n.changeLanguage("tr"); });
});
