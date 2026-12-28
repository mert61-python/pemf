// Author: mertaygn, cglrgrkn
/**
 * INC-A-39 (1) — Kontrol eşi (erken inceleme A:G5b-1b A-G5b-1b-GY-2: "Kontrol'deki kural da aynı — ControlScreen.tsx:1100"). Gözlem notu
 * penceresi RN Modal, içinde ACİL DURDUR yok; görünürlüğü yalnız çalışan bobin / durdurma turu / mandala bakıyordu. Kayan ACİL DURDUR'un
 * görünür kaldığı durumlarda (acil durdurma teyitsiz · geliştirici modülü sürüyor · canlı durumda seans hâlâ etkin · STM belirsiz) pencere
 * onu örtüyordu. KURAL Ana Ekran'la TEK kaynak (`useGozlemNotuGosterilebilir`): o durumlar geçince bekleyen not açılır.
 * Gerçek: ControlScreen + useSessionControl. Sahte: apiClient, pencere (her `visible` kaydedilir), modül sürüşü.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
let mockAktif = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/session/active"
      ? mockAktif
        ? { is_active: true, mode: "Manuel", frequency: 10, intensity: 1, duration_minutes: 10, elapsed_sec: 5, db_session_id: 41 }
        : { is_active: false }
      : null,
  ),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn() }));
let mockModul = false;
jest.mock("@/services/moduller", () => ({ ...jest.requireActual("@/services/moduller"), useModulSuruyor: () => mockModul }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: Record<string, unknown>;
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
jest.mock("@/components/domain/SessionProgressCard", () => {
  const { Text } = jest.requireActual("react-native");
  return { SessionProgressCard: (p: { onStop: () => void }) => <Text onPress={p.onStop}>kart-durdur</Text> };
});
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
const mockGorunur: boolean[] = [];
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { visible?: boolean }) => {
    mockGorunur.push(!!p.visible);
    return null;
  },
}));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Pencil } from "lucide-react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { yerelTeyitsizDuyur } from "@/services/acilDurdurNedenleri";

// UX-001 (+087, LISTE-243-TAMAM §1-5): not penceresi artık kendiliğinden AÇILMAZ — seans kartının yerinde isteğe bağlı TEK SATIR.
// "Sunuldu" = satır VAR ya da pencere açık (güvenlik iddiası ikisini de yasaklar); notuAc = satıra dokun → pencere açık mı.
let sonEkran: ReturnType<typeof render> | null = null;
const notSatiri = () => sonEkran?.queryByTestId("kontrol-gozlem-satiri-ac") ?? null;
const notSunuldu = () => notSatiri() !== null || mockGorunur[mockGorunur.length - 1] === true;
const notuAc = () => {
  const satir = notSatiri();
  if (satir) fireEvent.press(satir);
  return mockGorunur[mockGorunur.length - 1] === true;
};

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const temelAnlik = () => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], coils: [1, 2, 3, 4, 5, 6, 7].map(bobin), system: {}, sessions: [],
});

beforeEach(() => {
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockGorunur.length = 0;
  mockAktif = true;
  mockModul = false;
  mockSnap = temelAnlik();
  mockApiPost.mockImplementation(async (yol: string) => {
    if (yol === "/session/stop") mockAktif = false;
    return yol === "/coil/batch"
      ? { status: "success", results: [1, 2, 3, 4, 5, 6, 7].map(() => ({ status: "success" })) }
      : { status: "success" };
  });
});

async function durdurulmus(sonra: Record<string, unknown>, once: Record<string, unknown> = {}) {
  mockSnap = { ...temelAnlik(), ...once };
  const u = render(<ControlScreen />);
  sonEkran = u;
  await act(async () => {});
  await act(async () => {});
  mockSnap = { ...temelAnlik(), ...sonra };
  await act(async () => {
    fireEvent.press(u.getByText("kart-durdur"));
  });
  await act(async () => {});
  return u;
}

describe("INC-A-39 (1) Kontrol eşi — kayan ACİL DURDUR görünürken gözlem notu AÇILMAZ; durum geçince açılır", () => {
  it("KRİTİK: acil durdurma TEYİTSİZ (bobin çalışıyordu) → pencere KAPALI; teyit gelince bekleyen not AÇILIR", async () => {
    const u = await durdurulmus({ estopTeyit: { teyitli: false, calisiyordu: true, zaman: 5 } });
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    mockSnap = { ...temelAnlik(), estopTeyit: { teyitli: true, calisiyordu: true, zaman: 6 } };
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(notuAc()).toBe(true);
  });

  it.each([[320, 0], [384, 1]])("%i px: satırın adı kesilmez — dar telefonda düğmenin simgesi yer kaplamaz", async (width, icons) => {
    const spy = jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 640, scale: 2, fontScale: 1 });
    await durdurulmus({});
    expect(notSatiri()!.findAllByType(Pencil)).toHaveLength(icons);
    spy.mockRestore();
  });

  it("KRİTİK: geliştirici modülü sürüyor → pencere KAPALI; sürüş bitince açılır", async () => {
    mockModul = true;
    const u = await durdurulmus({});
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    mockModul = false;
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(notuAc()).toBe(true);
  });

  it("KRİTİK: canlı durumda seans hâlâ etkin (WS kapanışı geç) → KAPALI; kapanış gelince açılır", async () => {
    const etkin = { ...temelAnlik().activeTreatment, isActive: true, mode: "Manuel" };
    // Canlı durum seans boyunca ETKİNDİ (gerçek sıra): "yok → var" geçişi yok, kanca bunu yeni seans diye benimsemez (Y212).
    const u = await durdurulmus({ activeTreatment: etkin }, { activeTreatment: etkin });
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    mockSnap = temelAnlik();
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(notuAc()).toBe(true);
  });

  // INC-B-38 (3) (AG5b2-TD-2): pencere artık satıra dokununca açılıyor → asıl tehlike ÖNCE açılıp SONRA güvensiz duruma geçmek (pencere
  // native'de kayan ACİL DURDUR'u örter). Ana Ekran'daki eşi K-G5b2-1. Mandal kolunu ayrı etki de kapatır; aşağıdakileri YALNIZ görünürlük kapatır.
  it.each([
    ["başka istemci bobini enerjiledi", { coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ ...bobin(id), running: id === 3 })) }],
    ["teyitsiz ACİL DURDUR geldi", { estopTeyit: { teyitli: false, calisiyordu: true, zaman: 9 } }],
    ["canlı durumda seans başladı", { activeTreatment: { ...temelAnlik().activeTreatment, isActive: true, mode: "AI Pro" } }],
  ])("KRİTİK SIRA: pencere AÇIKKEN %s → pencere KAPANIR; durum geçince yazılmakta olan not GERİ gelir", async (_ad, tehlike) => {
    const u = await durdurulmus({});
    expect(notuAc()).toBe(true); // aparat: pencere gerçekten açık
    mockSnap = { ...temelAnlik(), ...tehlike };
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(mockGorunur[mockGorunur.length - 1]).toBe(false);
    mockSnap = temelAnlik();
    await act(async () => {
      u.rerender(<ControlScreen />);
    });
    expect(mockGorunur[mockGorunur.length - 1]).toBe(true);
  });

  it("KRİTİK (INC-A-69 (5)): ACİL DURDUR çubuğunun KENDİ basışı doğrulanamadı → pencere KAPALI; teyit gelince açılır", async () => {
    const cubuk = {};
    yerelTeyitsizDuyur(cubuk, true);
    const u = await durdurulmus({});
    expect(notSunuldu()).toBe(false);
    expect(mockGorunur).not.toContain(true);
    await act(async () => yerelTeyitsizDuyur(cubuk, false));
    u.rerender(<ControlScreen />);
    expect(notuAc()).toBe(true);
  });

  it("KARŞIT: hiçbiri yokken teyitli durdurmada pencere AÇILIR", async () => {
    await durdurulmus({});
    expect(notuAc()).toBe(true);
  });
});
