// Author: mertaygn, cglrgrkn
/**
 * INC-D-75 (2) + (3) (Y717 · erken inceleme B:G7b DG-1 / DG-2).
 * (2) GEÇ GELEN VERİ: seans bitince sunucu hasta alanını `active_treatment` kapanmadan ÖNCE boşaltabilir (ya da canlı durum bir an hastasız
 *     gelir). Bilinen ad boş adla EZİLİRSE not penceresi seansın hastasını adsız gösterir ve not hastasız kaydedilir. KURAL: aynı seansın
 *     bilinen adı korunur; ad SONRAKİ seansa taşınmaz.
 * (3) Hazır ayar'da yoğunluk alanı geçersizse uyarı alanın EKRANDAKİ adını söyler ("undefined" değil).
 * GERÇEK: ControlScreen. SAHTE: ağ · seans servisi · canlı veri · kimlik · not penceresi (aldığı `session` yakalanır).
 */
type NotOturumu = { patientName: string; obsKey: number } | null;
let mockNot: NotOturumu = null;
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { session: NotOturumu }) => { mockNot = p.session; return null; },
}));
const mockUyari = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockAktif = false;
let mockHasta: { name: string } | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async (y: string) => (y === "/hardware/auto_preset" ? { status: "success", parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } } : null)), platformAlert: (...a: unknown[]) => mockUyari(...a),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockAktif ? { mode: "Manuel", frequencyHz: 87, intensityMt: 1, durationSec: 600 } : null,
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: mockHasta,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0 })),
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
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const Kabuk = () => <AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>;
type Ekran = ReturnType<typeof render>;
/** Canlı durumun bir adımı: seans sürüyor mu + o anki hasta alanı. */
async function adim(u: Ekran, aktif: boolean, hasta: string | null) {
  mockAktif = aktif;
  mockHasta = hasta === null ? null : { name: hasta };
  u.rerender(<Kabuk />);
  await act(async () => {});
}
async function ac(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await act(async () => {});
  return u;
}
beforeEach(() => { mockAktif = false; mockHasta = null; mockNot = null; mockUyari.mockClear(); mockStart.mockClear(); });

describe("INC-D-75 (2) — not penceresinin hasta adı", () => {
  it("KRİTİK SIRA: hasta alanı seans KAPANMADAN önce boşaldı → not yine seansın hastasına (Boncuk)", async () => {
    const u = await ac();
    await adim(u, true, "Boncuk");
    await adim(u, true, null);
    await adim(u, false, null);
    expect(mockNot?.patientName).toBe("Boncuk");
  });

  it("KRİTİK SIRA: hasta adı seans başladıktan SONRA geldi → not o adla", async () => {
    const u = await ac();
    await adim(u, true, null);
    await adim(u, true, "Boncuk");
    await adim(u, false, "Boncuk");
    expect(mockNot?.patientName).toBe("Boncuk");
  });

  it("KRİTİK (yanlış hasta): biten seansın adı ADSIZ sonraki seansa TAŞINMAZ", async () => {
    const u = await ac();
    await adim(u, true, "Boncuk");
    await adim(u, false, null);
    const ilk = mockNot;
    await adim(u, true, null);
    await adim(u, false, null);
    expect(ilk?.patientName).toBe("Boncuk");
    expect(mockNot?.obsKey).not.toBe(ilk?.obsKey);
    expect(mockNot?.patientName).toBe("");
  });
});

describe("INC-D-75 (3) — Hazır ayar'ın geçersiz değer uyarısı", () => {
  it("KRİTİK: yoğunluk geçersizken uyarı alanın ekrandaki adını söyler; seans başlamaz", async () => {
    mockHasta = { name: "Boncuk" };
    const u = await ac();
    const etiket = /alan şiddeti/i;
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    fireEvent.changeText(u.getByLabelText(etiket), ".");
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    expect(mockUyari).toHaveBeenCalledTimes(1);
    const [baslik, govde] = mockUyari.mock.calls[0] as [string, string];
    expect(baslik).toBe("Geçersiz değer");
    expect(govde).toContain(String(u.getByLabelText(etiket).props.accessibilityLabel));
    expect(govde).not.toMatch(/undefined|intensity|\{\{/);
    expect(mockStart).not.toHaveBeenCalled();
  });
});
