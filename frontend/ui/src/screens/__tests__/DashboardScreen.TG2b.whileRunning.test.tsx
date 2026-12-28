// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 12, 163, 164, 171) — Ana Ekran, seans sürerken sağ sütunda sıradaki hastaları da gösterir; ama yalnız cihazın durumu
 * BİLİNİRKEN: bağlantı kopuk, veri bayat, kart belirsiz ya da durdurma teyitsizken ekranın tek işi izlemek ve durdurmaktır.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(), apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => null }));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => null }));
let mockActive = true;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockActive, treatment: mockActive ? { mode: "Manuel", durationSec: 1800, frequencyHz: 50, intensityMt: 1.5 } : null, elapsedSec: 600, remainingSec: 1200,
    loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(),
    emergencyStop: jest.fn(), benimse: jest.fn(), durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, ...mockLive,
  }),
}));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher", setUserMode: jest.fn() }),
}));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "hekim@klinik.test", operators: [], kimlikDbOkunamiyor: false }) }));
const mockNav = { navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} }, selectedPatient: null };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";

const coils = (running: boolean, connected = true) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running, connected, stm32Driven: true, frequencyHz: 50, dutyCycle: 40, dutyEtkin: 40, phase: 0, measuredFields: [] }));
const snapshot = (over: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Pamuk", species: "Köpek", owner: "Ayşe" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1.5, remainingMin: 20, elapsedSec: 600, durationSec: 1800 },
  coils: coils(true), notifications: [], system: {}, ...over,
});
const PATIENTS = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `u${n}`, name: `Hasta ${n}`, species: "Kedi" }));
let answers: Record<string, unknown>;

beforeEach(() => {
  mockActive = true;
  mockMode = "veterinarian";
  mockLive = { snapshot: snapshot() };
  mockNav.navigateTo.mockClear();
  mockNav.setSelectedPatient.mockClear();
  answers = {
    "/patients": { status: "success", data: PATIENTS },
    "/history/": [{ id: 1, patient_name: "Fantom A", treatment_mode: "Manuel", duration_minutes: 5, session_date: "2026-12-21", start_time: "10:00:00" }],
    "/ai/log": { status: "success", data: [] },
  };
  (apiGet as jest.Mock).mockImplementation(async (p: string) => answers[p.split("?")[0]] ?? null);
});
const draw = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};

it("seans sürerken son hastalardan ilk 4'ü; 'Seans' o hastayı seçip Seans ekranını açar, sürene dokunmaz", async () => {
  const u = await draw();
  expect(u.getByTestId("ana-seans-karti")).toBeTruthy();
  expect(u.getByTestId("ana-seans-hasta")).toHaveTextContent("Pamuk · Köpek · Sahip: Ayşe");
  expect(u.getAllByTestId(/^ana-son-hasta-\d$/)).toHaveLength(4);
  fireEvent.press(u.getByTestId("ana-son-hasta-1"));
  expect(mockNav.setSelectedPatient).toHaveBeenCalledWith(expect.objectContaining({ id: "u2" }));
  expect(mockNav.navigateTo).toHaveBeenCalledWith("control");
  expect(u.queryByTestId("ana-yeni-seans")).toBeNull();
});

it("araştırmada son deneyler", async () => {
  mockMode = "researcher";
  const u = await draw();
  expect(u.getByTestId("ana-son-deney-0")).toBeTruthy();
  expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
});

it.each<[string, Record<string, unknown>]>([
  ["bağlantı kopuk", { wsConnected: false }],
  ["veri bayat", { telemetryStale: true }],
  ["kart bağlı değil", { snapshot: snapshot({ stm: "offline" }) }],
  ["kartın durumu belirsiz", { donanimBelirsiz: true }],
  ["durdurma teyitsiz", { snapshot: snapshot({ estopTeyit: { teyitli: false, calisiyordu: true, zaman: 1 } }) }],
])("KRİTİK SIRA: %s → liste kalkar, seans kartı kalır; düzelince geri gelir", async (_name, broken) => {
  const u = await draw();
  expect(u.queryByTestId("ana-son-hastalar")).not.toBeNull();
  const healthy = mockLive;
  mockLive = { ...healthy, ...broken };
  u.rerender(<DashboardScreen />);
  await act(async () => {});
  expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
  expect(u.getByTestId("ana-seans-karti")).toBeTruthy();
  mockLive = healthy;
  u.rerender(<DashboardScreen />);
  await act(async () => {});
  expect(u.queryByTestId("ana-son-hastalar")).not.toBeNull();
});

it("KARŞIT: seans dışı enerjili bobinde (kanca seansı yok) liste yok", async () => {
  mockActive = false;
  mockLive = { snapshot: snapshot({ activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 } }) };
  const u = await draw();
  expect(u.getByTestId("ana-durum-karti")).toBeTruthy();
  expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
});

describe("boşta kabin (s. 9, 163, 164)", () => {
  const idle = (over: Record<string, unknown> = {}) => ({
    snapshot: snapshot({ patient: null, coils: coils(false), activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 }, ...over }),
  });
  beforeEach(() => { mockActive = false; mockLive = idle(); });

  it("cihaz hazırken içinde hayvan; hiç hasta yokken ya da kart yokken boş", async () => {
    const u = await draw();
    expect(u.queryByTestId("cabin-cat")).not.toBeNull();
    mockLive = idle({ stm: "offline", coils: coils(false, false) });
    u.rerender(<DashboardScreen />);
    expect(u.queryByTestId("cabin-cat")).toBeNull();
    expect(u.getByTestId("ana-kabin")).toBeTruthy();
    answers["/patients"] = { status: "success", data: [] };
    mockLive = idle();
    const empty = await draw();
    expect(empty.queryByTestId("cabin-cat")).toBeNull();
    expect(empty.getByTestId("ana-karsilama")).toBeTruthy();
  });

  it("eşleştirilmemiş telefonda özet iki satır: ne olduğu + ne yapılacağı", async () => {
    mockLive = { ...idle(), wsConnected: false, eslesmemis: true };
    const u = await draw();
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("EŞLEŞTİRİLMEMİŞ");
    expect(u.getByTestId("ana-cihaz-ozeti-alt").props.children).toBeTruthy();
  });
});
