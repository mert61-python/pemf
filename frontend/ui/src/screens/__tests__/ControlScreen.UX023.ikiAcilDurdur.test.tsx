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
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";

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
  // INC-A-9 (erken inceleme A-G5K-4 test, DÜŞÜK): bu iki kapı yalnız düğme SAYIYOR / ata zincirinde birbirini arıyordu → düğmelerden biri
  // basılamaz hâle gelse ya da yapışkan düğme kartın İÇİNE / ayrı bir kaba taşınsa (Y330 sticky kartla kaybolur) yine yeşildi. Artık DAVRANIŞ:
  // ikisi de basılınca ACİL DURDUR gider; yapışkan düğme kartla AYNI kabın doğrudan çocuğu ve kartın SONRASINDA.
  it.each([
    ["kartın ACİL DURDUR'u", (u: ReturnType<typeof render>) => u.getByLabelText("Acil durdurma — tüm bobinleri anında durdur")],
    ["yapışkan 'Tüm bobinleri acil durdur'", (u: ReturnType<typeof render>) => u.getByTestId("kontrol-acil-durdur-tum")],
  ])("KRİTİK: iki düğme AYNI ANDA ekranda ve %s BASILINCA ACİL DURDUR gider", async (_ad, dugme) => {
    seansAktif = true;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    expect(u.queryAllByLabelText("Acil durdurma — tüm bobinleri anında durdur")).toHaveLength(1);
    expect(u.queryByTestId("kontrol-acil-durdur-tum")).not.toBeNull();
    cagrilar.length = 0;
    await act(async () => {
      fireEvent.press(dugme(u));
    });
    expect(cagrilar).toContain("/hardware/emergency_stop");
    u.unmount();
  });

  it("KRİTİK: yapışkan düğme kartın SONRASINDA, ekran kabının doğrudan çocuğu (Y330 sticky kartla birlikte kaybolmaz)", async () => {
    seansAktif = true;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    type Dugum = { parent: Dugum | null; type: unknown; children: (Dugum | string)[] };
    const yapiskan = u.getByTestId("kontrol-acil-durdur-tum") as unknown as Dugum;
    const kart = u.UNSAFE_getByType(SessionProgressCard) as unknown as Dugum;
    const atalar = (n: Dugum) => {
      const l: Dugum[] = [];
      for (let p = n.parent; p; p = p.parent) l.push(p);
      return l;
    };
    // (1) yapışkan düğme kartın alt ağacında DEĞİL
    expect(atalar(yapiskan)).not.toContain(kart);
    // (2) en yakın ortak ata ile yapışkan düğme arasında HOST kap YOK (sticky ekran kabına göre çalışır, ayrı bir kutuya sarılmamış)
    const yAtalar = atalar(yapiskan);
    const kAtalar = atalar(kart);
    const ortak = yAtalar.find((p) => kAtalar.includes(p))!;
    const hostKapSirasi = yAtalar.findIndex((p) => typeof p.type === "string");
    expect(hostKapSirasi).toBeGreaterThanOrEqual(yAtalar.indexOf(ortak));
    // (3) ortak ata içinde kart ÖNCE, yapışkan düğme SONRA
    const sira = (n: Dugum) => ortak.children.findIndex((c) => c === n || (typeof c !== "string" && atalar(n).includes(c)));
    expect(sira(kart)).toBeGreaterThanOrEqual(0);
    expect(sira(kart)).toBeLessThan(sira(yapiskan));
    u.unmount();
  });
});
