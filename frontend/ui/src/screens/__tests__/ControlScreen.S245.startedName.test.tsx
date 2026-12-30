// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #16 — bu ekrandan başlatılan seansın kartı canlı durum gelene dek yalnız hastanın adını yazar. Adı gelmemiş hasta özetindeki tür ve
 * sahip başka hayvanın olabilir, adın yanına konmaz; canlı durum gelince (GEÇ GELEN VERİ) yazılır.
 * GERÇEK: ControlScreen. SAHTE: seans servisi, canlı durum, kartın çizimi (yalnız hasta satırı).
 */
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
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

const snap = (name: string, isActive: boolean) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name, species: "Kedi", breed: "", owner: "Ali" },
  activeTreatment: { isActive, mode: "Manuel", frequencyHz: 50, intensityMt: 0, remainingMin: 5, elapsedSec: 0, durationSec: 300, hastaAdi: isActive ? name : null },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 50, dutyCycle: 25, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] })),
});

it("KRİTİK SIRA: Başlat → kartta yalnız ad; canlı durum gelince tür ve sahip de", async () => {
  mockSnap = snap("", false);
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  expect(u.queryByTestId("kontrol-seans-hasta")).toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-toplu-baslat")); });
  expect(u.getByTestId("kontrol-seans-hasta")).toHaveTextContent("Boncuk");
  mockSnap = snap("Boncuk", true);
  await act(async () => { u.rerender(<ControlScreen />); });
  expect(u.getByTestId("kontrol-seans-hasta")).toHaveTextContent("Boncuk · Kedi · Sahip: Ali");
});
