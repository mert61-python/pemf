// Author: mertaygn, cglrgrkn
/**
 * SHP-13 d-kontrol (B3 · A:G5b-2 KAPI) — kart kolu G5-K'da yapıldı (altı karakterlik süre küçük yazı); bu kapı GERÇEK Kontrol çiziminde
 * (gerçek useSessionControl + SessionProgressCard, /session/active 180 dk) kalan sürenin kesilmeyen küçük yazıyla çizildiğini ölçer —
 * Kontrol kartı başka bir bileşenle değiştirilir ya da süre prop'u başka biçimde geçirilirse KIRMIZI. Ürün kodu değişmez.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: any;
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
let mockHafiza: { current: Record<string, unknown> } | undefined;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: null, kontrolHafizasi: mockHafiza }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";

import { StyleSheet } from "react-native";
import { getDesign } from "@/theme/design";

const yanit = (o: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });

/** jest penceresi (750 px) telefon düzeni. */
const FIGURE = getDesign({ phone: true, owner: false, large: false }).type.figure;
const boyut = (e: { props: { style?: unknown } }) => (StyleSheet.flatten(e.props.style as never) as { fontSize: number }).fontSize;
let sure = 180;

beforeEach(() => {
  mockHafiza = { current: {} };
  (global as any).fetch = jest.fn((url: string) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/session/active")
      return yanit({ is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: sure, elapsed_sec: 300 });
    return yanit({ status: "success" });
  });
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [],
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
      objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
    })),
    system: {}, sessions: [],
  };
});

describe("SHP-13 d-kontrol — Kontrol'deki uzun seansın kalan süresi kesilmez", () => {
  it("KRİTİK: 180 dk seans → kalan '17x:xx' normal süre boyundan KÜÇÜK, tek satır", async () => {
    sure = 180;
    const u = render(<ControlScreen />);
    await act(async () => {});
    await act(async () => {});
    const kalan = u.getAllByText(/^17\d:\d\d$/)[0];
    expect(boyut(kalan)).toBeLessThan(FIGURE);
    expect(kalan.props.numberOfLines).toBe(1);
    u.unmount();
  });

  it("KARŞIT: 30 dk seans → kalan 'mm:ss' normal boyda", async () => {
    sure = 30;
    const u = render(<ControlScreen />);
    await act(async () => {});
    await act(async () => {});
    expect(boyut(u.getAllByText(/^2\d:\d\d$/)[0])).toBe(FIGURE);
    u.unmount();
  });
});
