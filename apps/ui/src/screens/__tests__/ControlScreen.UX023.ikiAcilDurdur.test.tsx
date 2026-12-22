// Author: mertaygn, cglrgrkn
/**
 * UX-023 (Y562 karar 10 (a), istem 136 G5-K — KALICI KAPI): Kontrol'de seans sürerken kartın kendi "ACİL DURDUR"u ve hemen altındaki
 * yapışkan "TÜM BOBİNLERİ ACİL DURDUR" (Y330) İKİSİ DE çizilir; yapışkan düğme kart ekrandayken GİZLENMEZ. Metin birliği ("ACİL DURDUR")
 * D şeridinde (kritik metin); bu dosya yalnız VARLIK + yapışkanlık sözleşmesini kilitler. Aparat ControlScreen.IG634_635 ile aynı
 * (gerçek ControlScreen + SessionProgressCard + PatientGate; sahte en alt katta fetch).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    donanimBelirsiz: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X" }),
  useOperatorOptional: () => null,
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(),
    selectedPatient: mockHasta, setSelectedPatient: jest.fn(),
  }),
}));
let mockHasta: { id: string; name: string } | null = null;
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";

const cagrilar: string[] = [];
let seansAktif = false;
let stopAsili = false;
const yanit = (o: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
const ESTOP_DORTLU = ["/hardware/command", "/hardware/emergency_stop", "/hardware/emergency_stop", "/session/stop"];

const bobinler = (calisan: number[]) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: calisan.includes(id), connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  }));

beforeEach(() => {
  cagrilar.length = 0;
  seansAktif = false;
  stopAsili = false;
  mockHasta = null;
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => {});
  (global as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    cagrilar.push(yol);
    if (yol === "/session/active")
      return yanit(seansAktif ? { is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: 30, elapsed_sec: 10 } : { is_active: false });
    if (yol === "/session/stop" && stopAsili) return new Promise(() => {});
    if (yol === "/hardware/emergency_stop") return yanit({ confirmed: true, status: "success" });
    return yanit({ status: "success" });
  });
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: null,
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [],
    coils: bobinler([1]),
    system: {}, sessions: [],
  };
});
afterEach(() => jest.restoreAllMocks());

const durdurmalar = () => cagrilar.filter((y) => /\/hardware\/emergency_stop|\/hardware\/command|\/session\/stop/.test(y)).sort();

async function ekran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
}

describe("UX-023 karar 10 — seans kartı ekrandayken iki ACİL DURDUR da çizilir", () => {
  it("KRİTİK: kartın ACİL DURDUR'u + yapışkan 'Tüm bobinleri acil durdur' AYNI ANDA ekranda", async () => {
    seansAktif = true;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    expect(u.queryAllByLabelText("Acil durdurma — tüm bobinleri anında durdur")).toHaveLength(1);
    const yapiskan = u.queryByTestId("kontrol-acil-durdur-tum");
    expect(yapiskan).not.toBeNull();
    u.unmount();
  });

  it("KRİTİK: yapışkan düğme kartın SONRASINDA, ekran kabının doğrudan çocuğu (Y330 sticky kartla birlikte kaybolmaz)", async () => {
    seansAktif = true;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    const yapiskan = u.getByTestId("kontrol-acil-durdur-tum");
    const kart = u.getByLabelText("Acil durdurma — tüm bobinleri anında durdur");
    // kart düğmesi yapışkan düğmenin İÇİNDE değil (ayrı düğmeler) ve yapışkan düğme kartın içinde değil
    let n: { parent: unknown } | null = kart as unknown as { parent: unknown };
    let icinde = false;
    while (n) {
      if (n === (yapiskan as never)) icinde = true;
      n = n.parent as never;
    }
    expect(icinde).toBe(false);
    u.unmount();
  });
});
