// Author: mertaygn, cglrgrkn
/**
 * UX-101 (Kontrol kolu · istem 136 G5-K) — bağlantı yokken Kontrol'de "Başlat" ETKİN görünüyordu. KARAR: Başlat pasif + "önce bağlanın".
 * Üç başlatma düğmesi (Otomatik Başlat · Toplu Başlat · Bobin Ayarlarıyla Başlat) bağlantı yokken pasif, yanında neden yazılı; ACİL DURDUR
 * (kart + yapışkan) HER ZAMAN etkin (güvenlik yolu değişmez). Bağlantı geri gelince (geç gelen veri) düğmeler yeniden etkin.
 * Aparat ControlScreen.IG634_635 ile aynı.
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
let mockBagli = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockBagli, connectionQuality: mockBagli ? "live" : "offline", haveRealData: true,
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
const mockPanel: { coilId: number; connected: boolean; cihazBaglantisiYok?: boolean; eslesmemis?: boolean }[] = [];
jest.mock("@/components/domain/CoilParameterPanel", () => ({
  CoilParameterPanel: (p: { coilId: number; connected: boolean; cihazBaglantisiYok?: boolean }) => {
    mockPanel.push(p);
    return null;
  },
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";
import { eslesmeGerekli, eslesmeRehberiDinle, eslesmeTamam } from "@/services/pairingState";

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
  mockBagli = true;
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
    if (yol === "/hardware/auto_preset") return yanit({ status: "success", parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } });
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
const pasif = (e: { props: { accessibilityState?: { disabled?: boolean } } }) => e.props.accessibilityState?.disabled === true;

describe("UX-101 — bağlantı yokken Başlat pasif", () => {
  it("KRİTİK: Manuel sekmesinde Toplu Başlat + Bobin Ayarlarıyla Başlat PASİF, 'Önce cihaza bağlanın' yazılı", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    expect(pasif(u.getByTestId("kontrol-toplu-baslat"))).toBe(true);
    expect(pasif(u.getByTestId("kontrol-bobin-ayarlariyla-baslat"))).toBe(true);
    expect(u.queryAllByText("Önce cihaza bağlanın — bağlantı yokken seans başlatılamaz.").length).toBeGreaterThan(0);
    expect(pasif(u.getByTestId("kontrol-acil-durdur-tum"))).toBe(false); // ACİL DURDUR her zaman etkin
    u.unmount();
  });

  it("KRİTİK: Otomatik sekmesinde Başlat PASİF", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    await act(async () => { fireEvent.press(u.getByLabelText("Hazır ayar (literatür)")); });
    expect(u.queryByTestId("kontrol-once-hedef")).toBeNull(); // DA-07: tek neden yazılır — önce bağlantı
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    expect(u.queryByDisplayValue("25")).not.toBeNull(); // hedef ve doz hazır: kilit yalnız bağlantıdan
    expect(pasif(u.getByTestId("kontrol-otomatik-baslat"))).toBe(true);
    mockBagli = true;
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(pasif(u.getByTestId("kontrol-otomatik-baslat"))).toBe(false);
    u.unmount();
  });

  it("KRİTİK SIRA (DA-13): ret SONRADAN gelir → 'önce bağlanın' yerine eşleştirme düğmesi (rehberi açar) ve kartlara neden; eşleşince eski satır", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    const ac = jest.fn();
    const birak = eslesmeRehberiDinle(ac);
    const u = await ekran();
    expect(u.queryByTestId("kontrol-eslesme")).toBeNull();
    mockPanel.length = 0;
    act(() => eslesmeGerekli());
    expect(u.queryAllByTestId("kontrol-once-baglanin")).toHaveLength(0);
    expect(mockPanel.every((p) => p.eslesmemis === true && p.cihazBaglantisiYok === true)).toBe(true);
    fireEvent.press(u.getByTestId("kontrol-eslesme"));
    expect(ac).toHaveBeenCalledTimes(1);
    act(() => eslesmeTamam());
    expect(u.queryByTestId("kontrol-eslesme")).toBeNull();
    expect(u.queryAllByTestId("kontrol-once-baglanin").length).toBeGreaterThan(0);
    birak();
    u.unmount();
  });

  it("KARŞIT (DA-13): bağlantı varken eşleştirme satırı çıkmaz", async () => {
    act(() => eslesmeGerekli());
    const u = await ekran();
    expect(u.queryByTestId("kontrol-eslesme")).toBeNull();
    u.unmount();
    act(() => eslesmeTamam());
  });

  it("KRİTİK SIRA (veri geç gelir): önce bağlantısız çiz, bağlantı gelince düğmeler ETKİN, uyarı kalkar", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    const u = await ekran();
    mockBagli = true;
    u.rerender(<ControlScreen />);
    await act(async () => {});
    expect(pasif(u.getByTestId("kontrol-toplu-baslat"))).toBe(false);
    expect(u.queryAllByText("Önce cihaza bağlanın — bağlantı yokken seans başlatılamaz.")).toHaveLength(0);
    u.unmount();
  });
});

// INC-A-5 (erken inceleme A-G5K-4 dogruluk + A-PLT-3, DÜŞÜK · UX-101): yalnız 3 StartButton pasifti; Manuel'deki bobin kartlarının KENDİ
// "Başlat"ı (CoilParameterPanel, `connected` bayat `snapshot.stm === "online"`dan) bağlantı yokken ETKİNDİ. Kart bağlantı yokken "bağlı değil"
// alır (Başlat + girişler pasif, "Bobin bağlı değil" yazısı); DURDUR panelde `connected`'dan bağımsızdır (DURDURMA ASLA KİLİTLENMEZ — aynen).
describe("INC-A-5 — bağlantı yokken bobin kartlarının Başlat'ı da pasif", () => {
  const sonKartlar = () => {
    const son = new Map<number, boolean>();
    for (const p of mockPanel) son.set(p.coilId, p.connected);
    return son;
  };
  it("KRİTİK: bağlantı yok → her bobin kartı `connected=false`; bağlantı GELİNCE (veri geç gelir) yeniden `true`", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    mockPanel.length = 0;
    const u = await ekran();
    const yok = sonKartlar();
    expect(yok.size).toBeGreaterThanOrEqual(7); // aparat: kartlar çizildi
    expect([...yok.values()].every((c) => c === false)).toBe(true);
    mockPanel.length = 0;
    mockBagli = true;
    u.rerender(<ControlScreen />);
    await act(async () => {});
    expect([...sonKartlar().values()].slice(0, 7).every((c) => c === true)).toBe(true);
    u.unmount();
  });
});

// INC-A-20 (erken inceleme A:G5-K2 PLT-2): kart bağlantı yokken "Bobin bağlı değil" DEMEZ — ekran kartlara bağlantının yokluğunu ayrıca
// bildirir (bant "Cihaza bağlantı yok"); bağlantı gelince (veri geç gelir) bayrak kalkar.
describe("INC-A-20 — bağlantı yokken bobin kartlarına 'cihaz bağlantısı yok' bilgisi", () => {
  const sonBayrak = () => {
    const son = new Map<number, boolean | undefined>();
    for (const p of mockPanel) son.set(p.coilId, p.cihazBaglantisiYok);
    return son;
  };
  it("KRİTİK: bağlantı yok → her kart `cihazBaglantisiYok=true`; bağlantı GELİNCE false", async () => {
    mockBagli = false;
    mockHasta = { id: "h1", name: "Boncuk" };
    mockPanel.length = 0;
    const u = await ekran();
    const yok = sonBayrak();
    expect(yok.size).toBeGreaterThanOrEqual(7);
    expect([...yok.values()].every((c) => c === true)).toBe(true);
    mockPanel.length = 0;
    mockBagli = true;
    u.rerender(<ControlScreen />);
    await act(async () => {});
    expect([...sonBayrak().values()].slice(0, 7).every((c) => c === false)).toBe(true);
    u.unmount();
  });
});
