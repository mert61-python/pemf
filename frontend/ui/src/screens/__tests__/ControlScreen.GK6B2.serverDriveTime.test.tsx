// Author: mertaygn, cglrgrkn
/**
 * GK6 (B2) — AI Pro durdurulunca üstte "Seans bitti. 00:16", "Son deney" kartında "00:14 · bobinlerin çalıştığı süre" yazıyordu: biri ekranın
 * sayacı, öteki kendi saati. SÖZLEŞME: ikisi de seansın AYNI kaydındaki bobin süresini yazar (satır: `ControlScreen.GK6C9`); kayıt geç gelirse
 * gelince yazılır, hiç gelmezse kart kendi saatini gösterir. Gerçek: ekran, kayıt okuma. Sahte: seans kancası, ağ, panel (aldığı süreyi yazar).
 */
let mockSeans: { isActive: boolean; treatment: unknown; dbSessionId: number | null; elapsedSec: number; remainingSec: number; seansNesli: number; durdurmaTeyitsiz?: () => boolean };
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    loading: false, starting: false, sessionStopping: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockSeans,
  }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
const mockSnap = {
  gateway: "online", mqtt: "devre_disi", stm: "online",
  patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] })),
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "researcher" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/components/domain/AiProPanel", () => {
  const { Text } = jest.requireActual("react-native");
  return { AiProPanel: ({ bobinSuresiSn }: { bobinSuresiSn?: number | null }) => <Text testID="panel-suresi">{String(bobinSuresiSn)}</Text> };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { textOf } from "@/components/ui/__tests__/textOf";
import { DRIVE_TIME_ATTEMPTS, RECORD_RETRY_MS } from "@/hooks/useEndedSessionRecord";
import { ControlScreen } from "@/screens/ControlScreen";
import { apiGet } from "@/services/apiClient";

const AI_PRO = "AI Pro · Petri Kuyu · Kuyu C6";
const tedavi = (mode: string) => ({ mode, frequencyHz: 100, intensityMt: 1, durationSec: 1200 });
const BITTI = { isActive: false, treatment: null };
const kayitIstekleri = () => jest.mocked(apiGet).mock.calls.filter((c) => /^\/history\//.test(c[0])).map((c) => c[0]);
const satir = () => textOf(screen.getByTestId("kontrol-gozlem-satiri"));
const panelSuresi = () => textOf(screen.getByTestId("panel-suresi"));
/** Sunucunun seans kaydı yanıtları: test istediği anda çözer. */
let yanitlar: Record<string, (sn: number | null) => Promise<void>>;

async function ciz(over: Partial<typeof mockSeans>) {
  mockSeans = { ...mockSeans, ...over };
  await act(async () => { screen.rerender(<ControlScreen />); });
}
async function seansBasla(dbSessionId: number | null, mode = AI_PRO, seansNesli = 1) {
  await ciz({ isActive: true, treatment: tedavi(mode), dbSessionId, elapsedSec: 0, remainingSec: 1200, seansNesli });
}
async function seansBitir(elapsedSec = 16, remainingSec = 1184) {
  await ciz({ elapsedSec, remainingSec });
  await ciz(BITTI);
}

beforeEach(async () => {
  jest.useFakeTimers();
  yanitlar = {};
  jest.mocked(apiGet).mockReset().mockImplementation(((yol: string) => {
    const no = /^\/history\/(\d+)\/details$/.exec(yol)?.[1];
    if (!no) return Promise.resolve(null);
    return new Promise((coz) => {
      yanitlar[no] = async (sn) => { await act(async () => { coz({ session: { surus_sn: sn, damga_sn: 16, duration_minutes: 0, session_status: "stopped" } }); }); };
    });
  }) as never);
  mockSeans = { ...BITTI, dbSessionId: null, elapsedSec: 0, remainingSec: 0, seansNesli: 0 };
  render(<ControlScreen />);
  await act(async () => { fireEvent.press(screen.getByTestId("kontrol-sekme-aipro")); });
});
afterEach(() => jest.useRealTimers());

it("KRİTİK GEÇ GELEN VERİ: AI Pro durunca kayıt sonradan gelir; satır ve kart aynı süreyi yazar, kayıt bir kez okunur", async () => {
  await seansBasla(10);
  await seansBitir();
  expect(satir()).not.toMatch(/\d/);
  expect(panelSuresi()).toBe("undefined");
  await yanitlar["10"](14.3);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("14 sn"), "14.3"]);
  expect(kayitIstekleri()).toEqual(["/history/10/details"]);
});

it("KRİTİK GEÇ GELEN VERİ: satır kapandı ama bobin süresi henüz yazılmadı → yeniden okunur, gelince ikisi de düzelir; gelmezse bırakılır", async () => {
  const next = () => act(async () => { await jest.advanceTimersByTimeAsync(RECORD_RETRY_MS); });
  await seansBasla(10);
  await seansBitir();
  await yanitlar["10"](null);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("16 sn"), "null"]);
  await next();
  await yanitlar["10"](14.3);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("14 sn"), "14.3"]);
  await next();
  expect(kayitIstekleri()).toHaveLength(2);
  await seansBasla(11, AI_PRO, 2);
  await seansBitir();
  for (let i = 0; i < DRIVE_TIME_ATTEMPTS + 3; i += 1) { await yanitlar["11"](null); await next(); }
  expect(kayitIstekleri().filter((p) => p.includes("/11/"))).toHaveLength(DRIVE_TIME_ATTEMPTS);
});

it("KRİTİK: not satırı kapatılınca kart aynı süreyi göstermeyi sürdürür, kayıt yeniden okunmaz", async () => {
  await seansBasla(10);
  await seansBitir();
  await yanitlar["10"](14.3);
  await act(async () => { fireEvent.press(screen.getByTestId("kontrol-gozlem-satiri-atla")); });
  expect(screen.queryByTestId("kontrol-gozlem-satiri")).toBeNull();
  expect(panelSuresi()).toBe("14.3");
  expect(kayitIstekleri()).toEqual(["/history/10/details"]);
});

it.each([["Manuel", 10], ["Otomatik", 10]])("KRİTİK: %s seansının süresi AI Pro kartına verilmez", async (mode, no) => {
  await seansBasla(no, mode);
  await seansBitir();
  await yanitlar["10"](null);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("16 sn"), "null"]);
  await act(async () => { await jest.advanceTimersByTimeAsync(RECORD_RETRY_MS * 3); });
  expect(kayitIstekleri()).toHaveLength(1); // bobin süresi yalnız AI Pro'da beklenir
});

it("numarası bilinmeyen AI Pro seansı sorulmaz", async () => {
  await seansBasla(null);
  await seansBitir();
  expect([panelSuresi(), kayitIstekleri()]).toEqual(["null", []]);
});

it("KRİTİK: önceki AI Pro seansının süresi yeni seansa taşınmaz; geç gelen eski yanıt da yazılmaz", async () => {
  await seansBasla(10);
  await seansBitir();
  await yanitlar["10"](14.3);
  await seansBasla(11, AI_PRO, 2);
  expect(panelSuresi()).toBe("null");
  await seansBitir(40, 1160);
  expect(panelSuresi()).toBe("undefined");
  await yanitlar["10"](99);
  expect(panelSuresi()).toBe("undefined");
  await yanitlar["11"](38);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("38 sn"), "38"]);
  await seansBasla(12, "Manuel", 3);
  await seansBitir(50, 1150);
  await yanitlar["12"](null);
  expect([satir(), panelSuresi()]).toEqual([expect.stringContaining("16 sn"), "null"]);
});

it("durdurma doğrulanamadıysa not satırı çıkmaz, kart yine sunucunun süresini alır", async () => {
  await seansBasla(10);
  await ciz({ elapsedSec: 16, remainingSec: 1184, durdurmaTeyitsiz: () => true });
  await ciz(BITTI);
  await yanitlar["10"](14.3);
  expect(screen.queryByTestId("kontrol-gozlem-satiri")).toBeNull();
  expect(panelSuresi()).toBe("14.3");
});
