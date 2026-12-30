// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #37 — bilgisayar geri gelince Hastalar «yüklenemedi»de kalıyordu; Geçmiş, AI geçmişi ve Raporlar da aynı yolu kullanır. Bağlantı
 * dönünce her ekran okunamayan listesini kendisi yeniler, "Tekrar dene" beklenmez.
 */
const mockApiGet = jest.fn();
let mockConnected = false;
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => null),
  platformConfirm: jest.fn(async () => false),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null, navigate: jest.fn(), navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com", operators: [] }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, wsConnected: mockConnected, telemetryStale: false, sensorHistory: [] }),
}));

import { act, render, screen } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";
import { PatientScreen } from "@/screens/PatientScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";

const T = (k: string) => i18n.t(k as never) as unknown as string;
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const OK: Record<string, unknown> = { "/patients": { status: "success", data: [] }, "/ai/log": { status: "success", data: [] }, "/history/statistics": {}, "/history/": [] };
const answer = (path: string, fallback: unknown) => {
  if (!mockConnected) return fallback;
  const key = Object.keys(OK).find((k) => path.startsWith(k));
  return key ? OK[key] : {};
};

it.each<[string, React.ComponentType, string, string]>([
  ["Hastalar", PatientScreen, "hasta.liste.yuklenemedi", "/patients"],
  ["Geçmiş", TreatmentHistoryScreen, "seans.gecmis.yuklenemedi", "/history/?"],
  ["AI geçmişi", AiHistoryScreen, "ai.gecmis.yuklenemedi", "/ai/log"],
  ["Raporlar", KpiDashboardScreen, "ana.kpi.yuklenemedi", "/"],
])("KRİTİK: %s — bağlantı dönünce «yüklenemedi» kendiliğinden kalkar", async (_name, Screen, failedKey, path) => {
  mockConnected = false;
  mockApiGet.mockReset().mockImplementation(async (p: string, fallback: unknown) => answer(p, fallback));
  const u = render(<Screen />);
  await settle();
  expect(screen.queryByText(T(failedKey))).not.toBeNull();
  const before = mockApiGet.mock.calls.filter(([p]) => String(p).startsWith(path)).length;
  mockConnected = true;
  u.rerender(<Screen />);
  await settle();
  expect(mockApiGet.mock.calls.filter(([p]) => String(p).startsWith(path)).length).toBeGreaterThan(before);
  expect(screen.queryByText(T(failedKey))).toBeNull();
});
