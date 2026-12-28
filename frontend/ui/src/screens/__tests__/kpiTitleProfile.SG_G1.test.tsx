// Author: mertaygn
/**
 * SG.G1 (sahip gözlemi 2026-10-13: "Performans Raporu … klinikle araştırma modunun alakası yok") — KPI sayıları artık profilin
 * seanslarıdır (backend `X-PEMF-Profil`), ilk sayının adı da profilin dilinde (tasarım s. 60, 152). Sağlayıcısız çizimde veteriner metni.
 * ⚠️ DAVRANIŞSAL: GERÇEK `KpiDashboardScreen`, canlı veri `LiveDataContext` sahtesiyle.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online",
      patient: { name: "", species: "", breed: "", owner: "" },
      activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], coils: [], system: {}, sessions: [],
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod: string | null = "researcher";
let mockSaglayiciYok = false;
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => {
    if (mockSaglayiciYok) throw new Error("useUserMode must be used within a UserModeProvider");
    return { userMode: mockMod };
  },
}));

import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { KpiDashboardScreen } from "@/screens/KpiDashboardScreen";

async function baslik() {
  const u = render(<KpiDashboardScreen />);
  await waitFor(() => expect(apiGet).toHaveBeenCalled());
  return u;
}

afterEach(() => { mockMod = "researcher"; mockSaglayiciYok = false; });

it("KRİTİK: araştırma profilinde 'Toplam deney' — 'Toplam seans' ve 'Klinik' YOK", async () => {
  const u = await baslik();
  expect(u.getByText("Toplam deney")).toBeTruthy();
  expect(u.queryByText(/Toplam seans|Klinik/)).toBeNull();
});

it("veteriner profilinde 'Toplam seans'", async () => {
  mockMod = "veterinarian";
  const u = await baslik();
  expect(u.getByText("Toplam seans")).toBeTruthy();
  expect(u.queryByText("Toplam deney")).toBeNull();
});

it("sağlayıcısız çizim ÇÖKMEZ (veteriner metni)", async () => {
  mockSaglayiciYok = true;
  const u = await baslik();
  expect(u.getByText("Toplam seans")).toBeTruthy();
  expect(u.queryByText("Toplam deney")).toBeNull();
});
