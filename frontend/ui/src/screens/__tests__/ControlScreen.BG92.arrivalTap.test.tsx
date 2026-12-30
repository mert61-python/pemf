// Author: mertaygn, cglrgrkn
/**
 * BG92 (R4, 30-12) — hasta sayfasındaki «Seans Başlat»a çift basışın ikincisi, açılan Kontrol ekranındaki Başlat'a düşerse seans ONAYSIZ
 * başlardı (hasta seçili olduğu için soru sorulmaz). Ekran bir basışla açıldıysa Başlat yarım saniye basış almaz; durdurma hiç beklemez.
 * GERÇEK: ControlScreen, useSessionControl, apiClient, useTapGuard. SAHTE: ağ, bağlamlar.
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
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
// Bobin başı paneller ayrı kapıda (CoilParameterPanel.D182); burada ana Durdur ve seans kartı ölçülür.
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";
import { markScreenChange, TAP_GUARD_MS } from "@/hooks/useTapGuard";

let calls: string[] = [];
const reply = (o: unknown) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
beforeEach(() => {
  jest.useFakeTimers();
  calls = [];
  globalThis.fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    const path = String(url).replace("http://127.0.0.1:8000/api", "");
    calls.push(path);
    if (init?.body && JSON.parse(init.body).start === false) calls.push(`${path} DUR`);
    return reply(path === "/session/active" ? { is_active: false } : { status: "success" });
  }) as unknown as typeof fetch;
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [],
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
      objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
    })).concat([{ id: 8, running: false, connected: false, stm32Driven: false, frequencyHz: 0, dutyCycle: 0,
      objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] }]),
    system: {}, sessions: [],
  };
});
afterEach(() => jest.useRealTimers());

const starts = () => calls.filter((c) => c === "/session/start").length;
const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
async function open() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
}
const pressStart = (u: ReturnType<typeof render>) => act(async () => { fireEvent.press(u.getByText("Toplu Başlat")); });

it("KRİTİK: ekran bir basışla açıldıysa hemen gelen ikinci basış seans BAŞLATMAZ; yarım saniye sonra başlatır", async () => {
  markScreenChange();
  await pass(120);
  const u = await open();
  await pressStart(u);
  await pass(TAP_GUARD_MS - 1);
  await pressStart(u);
  expect(starts()).toBe(0);
  await pass(1);
  await pressStart(u);
  expect(starts()).toBe(1);
});

it("KARŞIT: basıştan yarım saniye sonra (ya da basış olmadan) açılan ekranda Başlat beklemez", async () => {
  markScreenChange();
  await pass(TAP_GUARD_MS);
  await pressStart(await open());
  expect(starts()).toBe(1);
});

it("KRİTİK: yeni açılan ekranda DURDURMA beklemez", async () => {
  mockSnap.activeTreatment = { ...mockSnap.activeTreatment, isActive: true, mode: "Manuel", remainingMin: 10, durationSec: 600 };
  mockSnap.coils[0].running = true;
  markScreenChange();
  const u = await open();
  await act(async () => { fireEvent.press(u.getAllByText("Durdur")[0]); });
  expect(calls).toContain("/coil/batch DUR");
});
