// Author: mertaygn, cglrgrkn
/**
 * INC-B-46 (1) (Y728) — "öneri alınamadı" satırı GERÇEK apiClient'ın her hata kolunda çıkar: ağ hatası (fetch TypeError — apiClient hiçbir ileti
 * GÖSTERMEZ, kusurun kendisi buydu), 8 sn zaman aşımı (AbortError) ve 5xx. Üçünde de Başlat kilidi kalkar.
 * GERÇEK: ControlScreen + apiClient. SAHTE: fetch · seans servisi · canlı veri · kimlik.
 */
let mockFetchKolu: "ag" | "sure" | "503" = "ag";
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(async () => true), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [], coils: [],
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/KabinSensoruKarti", () => ({ KabinSensoruKarti: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { setToastHandler } from "@/services/toastBridge";
import { textOf } from "./controlScreenKit";

const eskiFetch = global.fetch;
const tost = jest.fn((..._a: unknown[]) => true);
const oneriIstegi = jest.fn();
beforeEach(() => {
  tost.mockClear();
  oneriIstegi.mockClear();
  setToastHandler(tost as never);
  jest.spyOn(console, "error").mockImplementation(() => {});
  global.fetch = jest.fn(async (url: unknown, secenek?: { signal?: AbortSignal }) => {
    if (!String(url).endsWith("/hardware/auto_preset")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}), text: async () => "{}" };
    oneriIstegi();
    if (mockFetchKolu === "ag") throw new TypeError("Network request failed");
    if (mockFetchKolu === "503") {
      return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({ detail: "hazır değil" }), text: async () => '{"detail":"hazır değil"}' };
    }
    return new Promise((_c, reddet) => {
      secenek?.signal?.addEventListener("abort", () => reddet(Object.assign(new Error("Aborted"), { name: "AbortError" })));
    });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = eskiFetch;
  setToastHandler(null as never);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([["ag", 0], ["sure", 1], ["503", 1]] as const)("KRİTİK: %s kolunda satır çıkar; ilk hedefti → seçili hedef ve doz YOK, Başlat kapalı ve nedeni yazar, doz elle yazılabilir", async (kol, genelTost) => {
  mockFetchKolu = kol;
  jest.useFakeTimers();
  const u = render(<AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>);
  await act(async () => { await jest.advanceTimersByTimeAsync(0); });
  await act(async () => { fireEvent.press(u.getByText("Kas Spazmı")); });
  await act(async () => { await jest.advanceTimersByTimeAsync(kol === "sure" ? 8_500 : 0); });
  expect(oneriIstegi).toHaveBeenCalledTimes(1);
  const s = textOf(u.queryByTestId("kontrol-oneri-alinamadi")) ?? "";
  expect(s).toContain('"Kas Spazmı"');
  expect(s).not.toMatch(/Doku İyileşmesi|değişmedi/); // DA-07: seçilmemiş bir hedefin adı / dozu ekranda durmaz
  expect(u.getByTestId("kontrol-otomatik-baslat").props.accessibilityState?.disabled).toBe(true);
  expect(u.queryByText(/^Önce seans hedefini seçin/)).not.toBeNull();
  expect(u.queryByTestId("kontrol-oneri-elle-sec")).not.toBeNull();
  expect(tost).toHaveBeenCalledTimes(genelTost); // ağ kolunda genel ileti YOK → satır tek bilgidir
  u.unmount();
});
