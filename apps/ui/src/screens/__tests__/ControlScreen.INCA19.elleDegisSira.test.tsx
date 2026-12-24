// Author: mertaygn, cglrgrkn
/**
 * INC-A-19 (Y596 · erken inceleme A:G5-K2 A-G5K2-DG-1, DÜŞÜK) — INC-A-6 / UX-014: hazır ayar (literatür) yanıtı UÇUŞTAYKEN operatörün elle
 * yazdığı frekans / duty / süre / yoğunluk değeri, yanıt gelince EZİLİYORDU (elle düzenleme istek sıra numarasını artırmıyordu) ve "bu hedefe
 * özel doz" kaynak satırı elle yazılmış değerin kaynağıymış gibi geri geliyordu.
 * KURAL: elle düzenleme uçuştaki öneriyi geçersiz kılar — geç yanıt hiçbir alanı / kaynak satırını yazmaz, "alınıyor…" ipucu kalkar.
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

import { ControlScreen } from "@/screens/ControlScreen";

beforeEach(() => {
  mockApiPost.mockClear();
  mockKaynak = "literature_exact";
  mockKanit = undefined;
});

const TAM = "📖 Kaynak: uygulamadaki literatür protokol tablosu — bu hedefe özel doz.";

describe("INC-A-19 — elle düzenleme uçuştaki hazır ayar yanıtını geçersiz kılar", () => {
  it.each([
    ["frekans", "50", "33"],
    ["duty", "25", "34"],
    ["süre", "20", "35"],
    ["yoğunluk", "1.0", "1.5"],
  ])("KRİTİK: %s elle yazılınca geç gelen yanıt hiçbir alanı ve kaynak satırını yazmaz", async (_ad, eski, yeni) => {
    let coz!: (v: unknown) => void;
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)) as never);
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(screen.getByText("Enflamasyon Azaltma")); // yanıt uçuşta
    await act(async () => {});
    expect(screen.queryByText("Literatür önerisi alınıyor…")).not.toBeNull();
    fireEvent.changeText(screen.getByDisplayValue(eski), yeni);
    await act(async () => {});
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
    await act(async () => {
      coz({ status: "success", parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: "literature_exact" } });
    });
    expect(screen.queryByDisplayValue(yeni)).not.toBeNull();
    for (const v of ["87", "47", "27", "1.25"]) expect(screen.queryByDisplayValue(v)).toBeNull();
    expect(screen.queryByText(TAM)).toBeNull();
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
  });

  it("KARŞIT: elle düzenleme yoksa yanıt alanları ve kaynak satırını yazar", async () => {
    let coz!: (v: unknown) => void;
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)) as never);
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(screen.getByText("Enflamasyon Azaltma"));
    await act(async () => {});
    await act(async () => {
      coz({ status: "success", parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: "literature_exact" } });
    });
    expect(screen.queryByDisplayValue("87")).not.toBeNull();
    expect(screen.queryByText(TAM)).not.toBeNull();
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
  });
});
