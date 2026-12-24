// Author: mertaygn, cglrgrkn
/**
 * UX-076 (B3 · A:G5b-2) Kontrol kolu — sekmeler 34 px, hedef çipleri 25 px (ölçü). KURAL: Kontrol sekmeleri ≥ `touch.min`, hazır ayar hedef
 * çipleri ≥ `touch.sm` (ikincil hedef). Sekme adları iki satıra iner (UX-014 kapısı AYNEN).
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
import { spacing, touch } from "@/theme/tokens";

type Dugum = { props: { style?: unknown; accessibilityRole?: string; onPress?: unknown }; parent: Dugum | null };
const yukseklik = (d: Dugum) => (StyleSheet.flatten(d.props.style as never) as { minHeight?: number } | undefined)?.minHeight ?? 0;
/** Metnin en yakın dokunulabilir atası (onPress taşıyan host). */
const dokunulan = (d: Dugum): Dugum => {
  let x: Dugum | null = d;
  while (x && typeof x.props.onPress !== "function") x = x.parent;
  return x ?? d;
};

describe("UX-076 — Kontrol sekmeleri ve hedef çipleri dokunma hedefinde", () => {
  it("KRİTİK: dört sekme (Hazır ayar / Manuel / Kayıtlı ayarım / AI Pro) ≥ touch.min", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    for (const ad of ["Hazır ayar (literatür)", "Manuel", "Kayıtlı ayarım", "AI Pro"]) {
      expect(yukseklik(dokunulan(screen.getByText(ad) as unknown as Dugum))).toBeGreaterThanOrEqual(touch.min);
    }
  });

  // SHP-24 dördüncü sekmeyi ekleyince 360 px'te sekme başına ~49 px yazı kaldı → "Hazır ayar (literatür)" kesildi (ekran taraması 24-12).
  it("SHP-24: telefonda uzun adlı sekme daha geniş, yan boşluklar dar; masaüstünde dört sekme eşit", async () => {
    const sekme = (k: string) => StyleSheet.flatten(screen.getByTestId(`kontrol-sekme-${k}`).props.style as never) as { flex: number; padding: number; paddingHorizontal?: number };
    const olc = async (width: number, height: number) => {
      const casus = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });
      const u = render(<ControlScreen />);
      await act(async () => {});
      const s = ["automatic", "manual", "sablon", "aipro"].map(sekme);
      u.unmount();
      casus.mockRestore();
      return s;
    };
    const dar = await olc(360, 800);
    expect(dar.map((s) => s.paddingHorizontal)).toEqual([spacing.xs, spacing.xs, spacing.xs, spacing.xs]);
    expect(dar[0].flex).toBeGreaterThan(1.5);
    expect(dar.slice(1).map((s) => s.flex)).toEqual([1, 1, 1]);
    const genis = await olc(1366, 768);
    expect(genis.map((s) => [s.flex, s.paddingHorizontal])).toEqual([[1, undefined], [1, undefined], [1, undefined], [1, undefined]]);
  });

  it("KRİTİK: hazır ayar hedef çipleri ≥ touch.min (UX-076 ölçütü 44 px; 40'tı)", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByText("Hazır ayar (literatür)"));
    await act(async () => {});
    expect(yukseklik(dokunulan(screen.getByText("Enflamasyon Azaltma") as unknown as Dugum))).toBeGreaterThanOrEqual(touch.min);
  });
});
