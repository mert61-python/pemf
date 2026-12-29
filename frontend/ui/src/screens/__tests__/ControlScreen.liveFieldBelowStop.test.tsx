// Author: mertaygn, cglrgrkn
/**
 * Tasarım s. 91 — seans sürerken ACİL DURDUR düğmesi seans kartının hemen altındadır. "Canlı E-Alanı" kartı araya girip düğmeyi yaklaşık
 * 170 px aşağı itiyordu; kart artık sekme içeriğinin altındadır. Seans yokken ya da değer gelmemişken kart yine hiç çizilmez.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(), apiPost: jest.fn(async () => ({ status: "success" })), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "researcher", isResearcher: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/components/domain/AiProPanel", () => {
  const { View } = jest.requireActual("react-native");
  return { AiProPanel: () => <View testID="ai-pro-panel" /> };
});
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { ControlScreen } from "@/screens/ControlScreen";

const live = (eField: object | null) => {
  mockLive = {
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", patient: null, notifications: [], system: {}, sessions: [], eField,
      activeTreatment: { isActive: true, mode: "AI Pro", frequencyHz: 100, intensityMt: 1, remainingMin: 0, elapsedSec: 5, durationSec: 1200 },
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: true, connected: true, stm32Driven: true, frequencyHz: 100, dutyCycle: 50, measuredFields: [] })),
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0, donanimBelirsiz: false,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, alanHaritasi: null, alanAbone: jest.fn(),
  };
};
beforeEach(() => {
  jest.mocked(apiGet).mockImplementation((async (path: string, fallback: unknown) => (path === "/session/active"
    ? { is_active: true, mode: "AI Pro", frequency: 100, intensity: 1, duration_minutes: 20, elapsed_sec: 5, remaining_sec: 1195 } : fallback ?? null)) as never);
});

it.each(["automatic", "manual", "aipro"])("KRİTİK: %s sekmesinde sıra seans kartı → ACİL DURDUR → sekmeler → canlı E-alanı", async (tab) => {
  live({ cancer: 0.0022, healthy: 0.0026, ts: 1, activeCoils: 7, dutySum: 2.73, kaynak: "cst", ortam: "kuyu" });
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByTestId(`kontrol-sekme-${tab}`)); });
  const tree = JSON.stringify(u.toJSON());
  const order = ["kontrol-seans-karti", "kontrol-acil-durdur-tum", "kontrol-sekmeler", ...(tab === "aipro" ? ["ai-pro-panel"] : []), "efield-cst-kuyu"].map((id) => tree.indexOf(`"${id}"`));
  expect([order.every((i) => i > 0), order.slice().sort((a, b) => a - b)]).toEqual([true, order]);
  // Kart yalnız değer varken çizilir.
  live(null);
  u.rerender(<ControlScreen />);
  expect(JSON.stringify(u.toJSON())).not.toContain("efield-");
});
