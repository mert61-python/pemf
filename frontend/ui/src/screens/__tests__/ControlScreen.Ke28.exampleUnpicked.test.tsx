// Author: mertaygn, cglrgrkn
/**
 * K-e28 (E:G5-H, Y639 → D:G5-S; UX-041 kapsam dışı) — araştırma profilinde Kontrol'ün SON SAVUNMA başlatma kapısı "Hasta seçilmedi / Seansı
 * başlatmadan önce yukarıdan hasta seçin" diyordu; araştırmada kayıt "Örnek / Denek"tir (profil sözlüğü). Artık araştırma profilinde kritik
 * "Örnek seçilmedi" / "… yukarıdan örnek seçin …" (TR + EN); veteriner / ev sahibi AYNEN. Kapının KENDİSİ (seçimsiz başlamaz) değişmedi.
 * Düzenek `KP3-ControlScreen-start-gates.test.tsx`in aynısı (profil değişkenli).
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockSonHata: string | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => mockSonHata,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(),
    benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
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
let mockHasta: { id: string; name: string } | undefined;
let mockKip = "researcher";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
// UX-031: hasta seçmeden Başlat → hızlı seçim paneli (QuickPatient) kimliği useOperatorOptional'dan okur
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: mockHasta }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const bobin = (id: number, over: Record<string, unknown> = {}) => ({
  id, running: false, connected: false, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [], ...over,
});
const snapshot = (o: { calisan: boolean; espBagli?: boolean; hastaAdi?: string }) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: true,
  patient: { name: o.hastaAdi ?? "", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [],
  coils: [
    ...[1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, { running: o.calisan, connected: true, frequencyHz: 100, dutyCycle: 40 })),
    bobin(8, { running: o.calisan && o.espBagli !== false, connected: o.espBagli !== false, stm32Driven: false }),
  ],
  system: {}, sessions: [],
});

async function ekran(o: Parameters<typeof snapshot>[0], hasta?: { id: string; name: string }) {
  mockSnap = snapshot(o);
  mockHasta = hasta;
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
}
async function yaz(u: ReturnType<typeof render>, etiket: string, deger: string) {
  await act(async () => { fireEvent.changeText(u.getByLabelText(etiket), deger); });
}
async function bas(u: ReturnType<typeof render>, metin: string) {
  await pause();
  await act(async () => { fireEvent.press(u.getByText(metin)); });
}
const basliklar = () => mockAlert.mock.calls.map((c) => String(c[0]));
const yollar = () => mockApiPost.mock.calls.map((c) => String(c[0]));
const govde = (yol: string) => mockApiPost.mock.calls.find((c) => c[0] === yol)?.[1];

beforeEach(() => {
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockStart.mockClear();
  mockStart.mockImplementation(async () => true);
  mockSonHata = null;
});


describe("K-e28 — başlatma kapısı profil sözlüğüyle", () => {
  it("KRITIK K-e28: araştırma profilinde 'Örnek seçilmedi' + örnek yönergesi; seans BAŞLAMAZ", async () => {
    mockKip = "researcher";
    const u = await ekran({ calisan: false });
    await bas(u, T("kontrol.sekme.manuel"));
    await bas(u, T("kontrol.ekran.topluBaslat"));
    expect(mockAlert.mock.calls).toEqual([
      ["Örnek seçilmedi", "Seansı başlatmadan önce yukarıdan örnek seçin. Seans, geçmişe örnek bilgisiyle birlikte kaydedilir."],
    ]);
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("KARŞIT K-e28: veteriner profilinde 'Hasta seçilmedi' AYNEN", async () => {
    mockKip = "veterinarian";
    const u = await ekran({ calisan: false });
    await bas(u, T("kontrol.sekme.manuel"));
    await bas(u, T("kontrol.ekran.topluBaslat"));
    expect(basliklar()).toEqual(["Hasta seçilmedi"]);
    expect(mockStart).not.toHaveBeenCalled();
  });
});
