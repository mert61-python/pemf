// Author: mertaygn, cglrgrkn
/**
 * UX-031 (B3 · A:G5b-2) — hasta seçmeden Başlat'a basınca "Hasta seçilmedi — yukarıdan hasta seçin" uyarısı (KRİTİK metin — AYNEN) çıkıyor,
 * seçici 480 px yukarıda kalıyordu. KURAL: uyarı AYNEN + Başlat'ın HEMEN üstünde son 3 kayıt (QuickPatient); seçilince panel kalkar, hasta
 * seçili; başlatma kendiliğinden YAPILMAZ (startSession çağrılmaz). Hasta seçiliyken panel yok.
 */
let mockHasta: { id: string; name: string } | null = null;
const mockSec = jest.fn((h: { id: string; name: string } | null) => { mockHasta = h; });
const mockStart = jest.fn(async () => true);
const mockAlert = jest.fn();
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null,
    lastError: () => null, startSession: mockStart, stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? /* INC-A-53 (3): hızlı seçim sayfalı ister */ { data: ["Pamuk", "Boncuk", "Zeytin", "Duman"].map((name, i) => ({ id: `h${i}`, name })) } : null)),
  apiPost: jest.fn(async () => ({ status: "success", parameters: { freq: 87, duty: 47, duration: 30, intensity: 1, source: "literature_exact" } })),
  platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, running: false, connected: true, stm32Driven: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1 })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: mockHasta, setSelectedPatient: mockSec, kontrolHafizasi: { current: {} } }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause, textOf } from "./controlScreenKit";

beforeEach(() => {
  mockHasta = null;
  mockSec.mockClear();
  mockStart.mockClear();
  mockAlert.mockClear();
});

describe("UX-031 — hasta seçmeden Başlat → Başlat'ın üstünde son 3 kayıt", () => {
  // Hazır ayarda Başlat hasta seçilene dek kapalı ve nedeni üstünde yazar: paneli o neden satırı açar. Manuel'de Başlat uyarır.
  it.each([["kontrol-otomatik-baslat", null], ["kontrol-toplu-baslat", "Manuel"]])(
    "KRİTİK SIRA (%s): neden söylenir + panel (3 kayıt) → seç → panel kalkar, hasta seçili, başlatma YOK",
    async (dugme, sekme) => {
      const u = render(<ControlScreen />);
      await act(async () => {});
      await pause();
      if (sekme) fireEvent.press(u.getByText(sekme));
      else fireEvent.press(u.getByTestId("kontrol-hedef-0"));
      await act(async () => {});
      expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
      await pause();
      await act(async () => { fireEvent.press(u.getByTestId(dugme)); });
      await act(async () => {});
      if (sekme) expect(mockAlert.mock.calls[0]?.[0]).toBe("Hasta seçilmedi");
      else {
        expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull(); // kapalı düğme bir şey yapmaz
        expect(textOf(u.getByTestId("kontrol-once-hasta"))).toContain("hasta seçin");
        await act(async () => { fireEvent.press(u.getByTestId("kontrol-once-hasta")); });
        await act(async () => {});
        expect(mockAlert).not.toHaveBeenCalled();
      }
      expect(u.queryByTestId("kontrol-hasta-hizli")).not.toBeNull();
      expect(u.getAllByLabelText(/^Seç: /)).toHaveLength(3);
      await pause();
      await act(async () => { fireEvent.press(u.getByLabelText("Seç: Pamuk")); });
      u.rerender(<ControlScreen />);
      await act(async () => {});
      expect(mockSec).toHaveBeenCalledWith({ id: "h0", name: "Pamuk" });
      expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
      expect(mockStart).not.toHaveBeenCalled();
    },
  );

  it("KARŞIT: panel açıkken hasta ÜSTTEKİ kapıdan seçilirse panel kendiliğinden kalkar", async () => {
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-once-hasta")); });
    await act(async () => {});
    expect(u.queryByTestId("kontrol-hasta-hizli")).not.toBeNull();
    mockHasta = { id: "h9", name: "Tarçın" };
    u.rerender(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
  });

  it("KARŞIT: hasta seçiliyken Başlat → uyarı / panel YOK, başlatma gider", async () => {
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    expect(mockAlert).not.toHaveBeenCalled();
    expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull();
    expect(mockStart).toHaveBeenCalledTimes(1);
  });
});
