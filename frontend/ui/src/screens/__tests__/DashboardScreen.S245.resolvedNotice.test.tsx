// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #58 — kablo takılıp kilit açıldıktan sonra Ana Ekran'da «bobinler durmamış olabilir, gücü kesin» uyarısı ve kırmızı «Cihaz hazır»
 * kalıyordu. Sunucu nedeni kalkan uyarıya `cozuldu` yazar; o satır uyarı sayılmaz. GEÇ GELEN VERİ: işaret, ekran açıkken gelir.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => null }));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => null }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false, connectionQuality: "live", haveRealData: true,
    sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} }, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

const TEXT = "Bobinler durmamış olabilir. Cihazın gücünü kesin.";
const snapshot = (notice: Record<string, unknown>) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null, system: {},
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 30, magneticMt: 0, currentA: 0, ambientTemp: 25, measuredFields: [] })),
  notifications: [{ id: 1, message: TEXT, level: "error", timestamp: "2026-12-30T10:00:00", ...notice }],
});

it("KRİTİK SIRA: uyarı açıkken özet kırmızı ve uyarı ekrandadır; `cozuldu` gelince ikisi de kalkar", async () => {
  mockSnap = snapshot({});
  const u = render(<DashboardScreen />);
  await act(async () => {});
  const color = () => (StyleSheet.flatten(u.getByTestId("ana-cihaz-ozeti").props.style) as { color?: string }).color;
  expect([color(), u.queryByText(TEXT) !== null]).toEqual([colors.dangerText, true]);
  mockSnap = snapshot({ cozuldu: true });
  u.rerender(<DashboardScreen />);
  await act(async () => {});
  expect([color() === colors.dangerText, u.queryAllByText(new RegExp(TEXT)).length]).toEqual([false, 0]);
});
