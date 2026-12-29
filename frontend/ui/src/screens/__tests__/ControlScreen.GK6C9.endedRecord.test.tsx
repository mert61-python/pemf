// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-C9 — biten seansın satırı KAYDIN süresini ve durumunu yazar.
 *
 * ÖLÇÜLEN KUSUR (T08 / T22): program seans sırasında kapanıp geri gelince Seans ekranı "Seans bitti. Boncuk · 00:40" yazıyor, hemen altında
 * "Boncuk'un seansı yarıda kaldı, 18 sn sürdü." diyordu. Üstteki, bağlantı kopukken de işleyen ekran sayacıydı (AI Pro'da 00:22 ile 2 sn).
 *
 * GEÇ GELEN VERİ: kayıt seansın bitişinden SONRA gelir (program açılıyor, satır henüz mühürlenmedi) → o ana dek süre yazmaz, gelince yeniden çizilir.
 */
let mockRecord: unknown = null;
const mockGet = jest.fn(async (path: string) => (path.startsWith("/history/") ? mockRecord : null));
let mockSession: object = {};
let mockConnected = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: (path: string) => mockGet(path), apiPost: jest.fn(async () => null), platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, starting: false, sessionStopping: false, stopping: false, error: null,
    lastError: () => null, startSession: jest.fn(async () => true), stopSession: jest.fn(), emergencyStop: jest.fn(), dbSessionId: null, benimse: jest.fn(),
    ...mockSession,
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online", patient: { name: "Boncuk" }, notifications: [], system: {}, sessions: [],
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  coils: [{ id: 1, running: false, connected: true, stm32Driven: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1 }],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockConnected, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, render } from "@testing-library/react-native";
import { CircleCheck, History } from "lucide-react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";
import { RECORD_ATTEMPTS, RECORD_RETRY_MS } from "@/hooks/useEndedSessionRecord";

/** Ekran 40 sn sayıyor; kopuklukta da saydığı için kaydın süresi değildir. */
const running = (mode = "Manuel", dbSessionId: number | null = 41) => ({
  isActive: true, dbSessionId, elapsedSec: 40, remainingSec: 560,
  treatment: { isActive: true, mode, patientName: "Boncuk", frequencyHz: 10, intensityMt: 1, elapsedSec: 40, durationSec: 600, remainingMin: 9 },
});
const record = (o: object) => ({ session: { id: 41, session_status: "completed", duration_minutes: 0, start_time: "10:00:00", end_time: "10:00:40", ...o } });
const CUT = { session_status: "ABORTED_DUE_TO_POWER", damga_sn: 18.4 };

const flush = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const wait = (ms = RECORD_RETRY_MS) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
async function endSession(session = running()) {
  mockSession = session;
  const u = render(<ControlScreen />);
  await flush();
  mockGet.mockClear();
  mockSession = {};
  u.rerender(<ControlScreen />);
  await flush();
  return u;
}
type Screen = Awaited<ReturnType<typeof endSession>>;
const row = (u: Screen) => u.getByTestId("kontrol-gozlem-satiri");
const has = (u: Screen, Icon: typeof History) => row(u).findAll((n: { type: unknown }) => n.type === Icon).length > 0;
const reads = () => mockGet.mock.calls.filter(([p]) => p === "/history/41/details").length;

beforeEach(() => {
  jest.useFakeTimers();
  mockRecord = null;
  mockConnected = true;
  mockGet.mockClear();
});
afterEach(() => jest.useRealTimers());

it("KRİTİK: program kapanıp geri gelince satır kaydın süresini yazar; yeşil onay ve 'Seans bitti' yok", async () => {
  mockRecord = record(CUT);
  const u = await endSession();
  expect(row(u)).toHaveTextContent(/Seans yarıda kaldı\.Boncuk · 18 sn/);
  expect(row(u)).not.toHaveTextContent(/00:40|Seans bitti/);
  expect([has(u, History), has(u, CircleCheck)]).toEqual([true, false]);
});

it("AI Pro'da kesinti: bobinlerin sürdüğü süre", async () => {
  mockRecord = record({ ...CUT, damga_sn: 22, surus_sn: 2.9 });
  const u = await endSession(running("AI Pro · Petri Kuyu"));
  expect(row(u)).toHaveTextContent(/Seans yarıda kaldı\.Boncuk · 2 sn/);
});

it("SIRA: kayıt gelmeden süre ve onay yok; satır henüz mühürlenmediyse beklenir, gelince yeniden çizilir", async () => {
  const u = await endSession();
  const early = () => {
    expect(row(u)).toHaveTextContent(/Seans bitti\.Boncuk/);
    expect(row(u)).not.toHaveTextContent(/·|\d/);
    expect(has(u, CircleCheck)).toBe(false);
  };
  early();
  mockRecord = record({ session_status: "active", duration_minutes: null, end_time: null });
  await wait();
  early();
  mockRecord = record(CUT);
  await wait();
  expect(row(u)).toHaveTextContent(/Seans yarıda kaldı\.Boncuk · 18 sn/);
  const n = reads();
  await wait(RECORD_RETRY_MS * 5);
  expect(reads()).toBe(n); // kayıt geldi → bir daha sorulmaz
});

it("SIRA: denemeler bittiyse bağlantı gelince yeniden okunur", async () => {
  const u = await endSession();
  for (let i = 0; i < RECORD_ATTEMPTS + 3; i += 1) await wait();
  expect(reads()).toBe(RECORD_ATTEMPTS);
  mockConnected = false;
  u.rerender(<ControlScreen />);
  mockRecord = record(CUT);
  mockConnected = true;
  u.rerender(<ControlScreen />);
  await flush();
  expect(row(u)).toHaveTextContent(/18 sn/);
});

it.each([
  ["completed", 10, /Seans tamamlandı\.Boncuk · 10 dk/, true],
  ["stopped", 3, /Seans bitti\.Boncuk · 3 dk/, true],
  ["interrupted", 3, /Seans yarıda kaldı\.Boncuk · 3 dk/, false],
  ["aborted_duration_unknown", null, /Seans yarıda kaldı\.BoncukGözlem/, false],
])("kaydın durumu başlığı belirler: %s", async (session_status, duration_minutes, text, check) => {
  mockRecord = record({ session_status, duration_minutes, start_time: null, end_time: null });
  const u = await endSession();
  expect(row(u)).toHaveTextContent(text);
  expect(has(u, CircleCheck)).toBe(check);
});

it("kaydı bilinmeyen seansta süre uydurulmaz ve sorulmaz", async () => {
  mockRecord = record(CUT);
  const u = await endSession(running("Manuel", null));
  expect(row(u)).toHaveTextContent(/Seans bitti\.Boncuk/);
  expect(row(u)).not.toHaveTextContent(/\d/);
  expect(mockGet.mock.calls.filter(([p]) => p.startsWith("/history/"))).toEqual([]);
});

it("ekran kapanınca bekleyen okuma düşer", async () => {
  const u = await endSession();
  const n = reads();
  u.unmount();
  await wait(RECORD_RETRY_MS * 3);
  expect(reads()).toBe(n);
});
