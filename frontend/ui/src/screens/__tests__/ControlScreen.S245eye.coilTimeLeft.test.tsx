// Author: mertaygn, cglrgrkn
/** 2.4.5 göz R1-11 — seans yokken tek bobin sürülüyor: sunucunun bildirdiği kalan süre o bobinin satırında, alan sonradan gelince de (GEÇ GELEN VERİ). */
let mockActive = false;
let mockSnap: Record<string, unknown>;
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => null), apiGet: jest.fn(async () => null), platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true) }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockActive, treatment: mockActive ? { mode: "Manuel", frequencyHz: 50, intensityMt: 0, remainingMin: 5, elapsedSec: 0, durationSec: 300, isActive: true } : null,
    elapsedSec: 0, remainingSec: 300, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(async () => { mockActive = true; return true; }), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0 }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: { id: "p1", name: "Boncuk" } }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: (p: { subject?: React.ReactNode }) => p.subject ?? null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

const snap = (coil: object) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 50, intensityMt: 0, remainingMin: 5, elapsedSec: 0, durationSec: 300, hastaAdi: null },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 50, dutyCycle: 25, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [], ...(id === 3 ? coil : {}) })),
});

it("KRİTİK SIRA: kalan süre yalnız çalışan bobinin satırında; eski sunucuda yok, alan gelince çıkar, bobin durunca kalkar", async () => {
  mockSnap = snap({ running: true });
  const u = render(<ControlScreen />);
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  expect(u.queryByText("kalan")).toBeNull();
  mockSnap = snap({ running: true, remainingSec: 1182 });
  await act(async () => { u.rerender(<ControlScreen />); });
  expect(u.getAllByText("19:42")).toHaveLength(1);
  mockSnap = snap({ running: false, remainingSec: null });
  await act(async () => { u.rerender(<ControlScreen />); });
  expect(u.queryByText("kalan")).toBeNull();
});
