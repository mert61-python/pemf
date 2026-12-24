// Author: mertaygn, cglrgrkn
/**
 * SHP-12 c (a) + TESTID-G7-G6 / SHP-24 yeri (B3 · A:G5b-2):
 *  - "Manuel" sekmesinin simgesi (🎛 renkli emoji, koyu gri düğmeler) koyu zeminde GÖRÜNMÜYORDU → metin glifi (`⚙︎`, metin sunumu) sekme yazısıyla
 *    AYNI renkte çizilir (seçiliyken açık renk). Öteki sekme simgeleri AYNEN.
 *  - G7 (SHP-24 "Kayıtlı ayarım" sekmesi, B:G7b) ve öğretici (G8) için sekmeler KALICI kimlik taşır: `kontrol-sekme-<anahtar>`; sekme anahtarı
 *    türü `sablon`u da tanır (B'nin yasak listesindeki AppNavContext belleği dahil — A açar, sekme girdisini B ekler).
 */
let mockKaynak = "literature_exact";
let mockKanit: string | undefined;
const mockApiPost = jest.fn(async () => ({
  status: "success",
  parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: mockKaynak, ...(mockKanit ? { evidence: mockKanit } : {}) },
}));

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));

jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 600,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, running: false, connected: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1,
  })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { ControlScreen } from "@/screens/ControlScreen";

const renk = (el: { props: { style?: unknown } }) => (StyleSheet.flatten(el.props.style as never) as { color?: string } | undefined)?.color;

describe("SHP-12 c (a) — Manuel sekme simgesi koyu zeminde görünür", () => {
  it("KRİTİK: Manuel simgesi metin glifi (renkli emoji değil) ve sekme yazısıyla AYNI renkte; seçilince birlikte değişir", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    const sekme = screen.getByTestId("kontrol-sekme-manual");
    const [simge, yazi] = sekme.findAll((n: { type: unknown; props: { children?: unknown } }) => n.type === "Text" && typeof n.props.children === "string") as never[];
    expect((simge as { props: { children: string } }).props.children).toBe("⚙\uFE0E");
    expect(renk(simge)).toBe(renk(yazi));
    const seciliRenk = renk(simge);
    fireEvent.press(screen.getByTestId("kontrol-sekme-automatic"));
    await act(async () => {});
    const [simge2, yazi2] = screen.getByTestId("kontrol-sekme-manual").findAll((n: { type: unknown; props: { children?: unknown } }) => n.type === "Text" && typeof n.props.children === "string") as never[];
    expect(renk(simge2)).toBe(renk(yazi2));
    expect(renk(simge2)).not.toBe(seciliRenk);
  });
});

describe("TESTID-G7-G6 / SHP-24 — sekmelerin kalıcı kimlikleri", () => {
  it("KRİTİK: her sekme `kontrol-sekme-<anahtar>` taşır ve tab rolünde", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    for (const k of ["automatic", "manual", "aipro"]) {
      expect(screen.queryByTestId(`kontrol-sekme-${k}`)?.props.accessibilityRole).toBe("tab");
    }
  });
});
