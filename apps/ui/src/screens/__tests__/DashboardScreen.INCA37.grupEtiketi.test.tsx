// Author: mertaygn, cglrgrkn
/**
 * INC-A-37 (Y659 / Y668 · R4a-7 X-1 / MET-2, DÜŞÜK) — Ana Ekran durum kartı (seanssız enerjili donanım + hasta / örnek) araştırma profilinde
 * örneğin `owner` alanını "Sahip:" diye basıyordu; E:G5-H UX-040'tan beri araştırmada bu alan örneğin GRUBU (hasta.kart.grup "Grup: …").
 * KURAL: araştırmada "Grup: <grup>", veteriner / ev sahibinde "Sahip: <ad>" AYNEN.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => null }));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => null }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false,
    error: null, lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
let mockSnap: Record<string, unknown>;
let mockWs = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockWs, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: mockWs ? "live" : "offline", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
let mockNav: { navigateTo: jest.Mock; setSelectedPatient: jest.Mock; kontrolHafizasi: { current: Record<string, unknown> } };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ ...mockNav, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, render } from "@testing-library/react-native";
import React from "react";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";

const mockGet = apiGet as jest.Mock;
const bobinler = (calisan: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: id <= calisan, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null,
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(0), notifications: [], system: {}, ...o,
});
const HASTALAR = [
  { id: "u1", name: "Pamuk", species: "Kedi", breed: "Tekir" },
  { id: "u2", name: "Boncuk", species: "Kedi", breed: "" },
  { id: "u3", name: "Zeytin", species: "Köpek", breed: "" },
  { id: "u4", name: "Dördüncü", species: "Kedi", breed: "" },
];
const SEANSLAR = [
  { id: 9, patient_name: "Fantom A", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20 },
  { id: 8, patient_name: "", started_epoch: Date.UTC(2026, 11, 20, 12, 2) / 1000, treatment_mode: "Manuel", duration_minutes: null },
];
const ANALIZLER = [{ id: 3, module_label: "Petri", patient_name: "Petri 24-1", created_at: "2026-12-21T23:22:00" }, { id: 2, module_label: "Fantom", patient_name: "" }];

/** Yol → yanıt. */
let yanitlar: Record<string, unknown>;
const yolAnahtari = (p: string) => p.split("?")[0];

beforeEach(() => {
  mockSnap = anlik();
  mockWs = true;
  mockMod = "veterinarian";
  mockNav = { navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } };
  yanitlar = { "/patients": { status: "success", data: HASTALAR }, "/history/": SEANSLAR, "/ai/log": { status: "success", data: ANALIZLER } };
  mockGet.mockReset();
  mockGet.mockImplementation((p: string) => Promise.resolve(yolAnahtari(p) in yanitlar ? yanitlar[yolAnahtari(p)] : null));
});

const ciz = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};

describe("INC-A-37 — durum kartında araştırmada 'Grup:', klinikte 'Sahip:'", () => {
  it("KRİTİK: araştırma — örneğin grubu 'Grup: Deney' (Sahip: YOK)", async () => {
    mockMod = "researcher";
    mockSnap = anlik({ coils: bobinler(1), patient: { name: "Petri 24-1", species: "Petri", breed: "", owner: "Deney" } });
    const u = await ciz();
    expect(u.queryByText("Grup: Deney")).not.toBeNull();
    expect(u.queryByText(/Sahip:/)).toBeNull();
  });

  it("KARŞIT: veteriner — 'Sahip: Ayşe' AYNEN (Grup: YOK)", async () => {
    mockSnap = anlik({ coils: bobinler(1), patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "Ayşe" } });
    const u = await ciz();
    expect(u.queryByText(/Sahip: ?Ayşe/)).not.toBeNull();
    expect(u.queryByText(/Grup:/)).toBeNull();
  });
});
