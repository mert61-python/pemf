// Author: mertaygn, cglrgrkn
/**
 * SHP-6 (2) (istem 136 G1) — Ana Ekran'ın bağlantı rozeti: eşleşmesi kaldırılmış telefon, soketi de kapalıyken "ÇEVRİMDIŞI" değil
 * kırmızı "EŞLEŞTİRİLMEMİŞ" der (cihaz ağda; eksik olan eşleşme — "Düğme etiketi gerçeği söylesin"). Açık ve geçerli soket varken
 * (başka cihazın 401'i) CANLI doğrudur. "Cihaz Ağı" rozeti boşalan anlık görüntüden (gateway offline) gelir — LiveDataContext.SHP6.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
let mockCanli: { wsConnected: boolean; eslesmemis?: boolean };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "offline", mqtt: "devre_disi", stm: "offline", internet: "offline", patient: null,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [], notifications: [], system: {},
    },
    connectionQuality: mockCanli.wsConnected ? "live" : "offline",
    haveRealData: false, telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, ...mockCanli,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));

import { render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

const renk = (u: ReturnType<typeof render>, metin: string) => StyleSheet.flatten(u.getByText(metin).props.style)?.color;

it("KRİTİK: eşleştirilmemiş + soket kapalı → rozet kırmızı 'EŞLEŞTİRİLMEMİŞ' (ÇEVRİMDIŞI / CANLI değil)", () => {
  mockCanli = { wsConnected: false, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("CANLI")).toBeNull();
  expect(u.queryByText("BAĞLI DEĞİL")).toBeNull(); // UX-101: TR rozet "OFFLINE" → "BAĞLI DEĞİL"
  expect(renk(u, "EŞLEŞTİRİLMEMİŞ")).toBe(colors.danger);
});

it("KARŞIT: eşleştirilmemiş sinyali var ama soket AÇIK ve geçerli → CANLI (başka cihazın 401'i bu bağlantıyı yalanlamaz)", () => {
  mockCanli = { wsConnected: true, eslesmemis: true };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("CANLI")).not.toBeNull();
  expect(u.queryByText("EŞLEŞTİRİLMEMİŞ")).toBeNull();
});

it("KARŞIT: eşleşmiş, soket kapalı → eskisi gibi ÇEVRİMDIŞI (sarı; UX-101'den beri TR 'BAĞLI DEĞİL')", () => {
  mockCanli = { wsConnected: false };
  const u = render(<DashboardScreen />);
  expect(u.queryByText("EŞLEŞTİRİLMEMİŞ")).toBeNull();
  expect(renk(u, "BAĞLI DEĞİL")).toBe("#f59e0b");
});
