/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: sayfa kendi kendine kayarken yapılan basış (tarayıcı `click` üretmez) Kontrol ve Ana Ekran'ın kendi durdurma düğmelerinde de
 * durdurur (`useStopPress`). Ölçülen: giden istek. GERÇEK: ekranlar, `useSessionControl`, `apiClient`, react-native-web. Sahte: `fetch`, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, donanimBelirsiz: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }), useOperatorOptional: () => null }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: "1", name: "Boncuk" }, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));

import React from "react";
import { ekranEni, Sahne } from "@/context/__tests__/operatorRig";
import { pass, SETTLE_MS, tapWhileScrolling } from "@/hooks/__tests__/scrollTapRig";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";

const EMERGENCY = ["/hardware/command", "/hardware/emergency_stop", "/hardware/emergency_stop", "/session/stop"];
const sent: string[] = [];
let running: Record<string, unknown>;
const stops = () => sent.filter((p) => /emergency_stop|\/hardware\/command|\/session\/stop|\/coils?\//.test(p)).sort();
const snap = (session: boolean) => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: null, notifications: [], system: {}, sessions: [],
  activeTreatment: { isActive: session, mode: "Manuel", frequencyHz: 40, intensityMt: 1, remainingMin: 9, elapsedSec: 30, durationSec: 600, sessionId: session ? 7 : null },
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: id === 1, connected: true, stm32Driven: true, frequencyHz: 40, dutyCycle: 20, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
});
const byId = (id: string) => {
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (!el) throw new Error(`${id} yok: ${document.body.textContent?.slice(0, 300)}`);
  return el;
};

let s: Sahne;
beforeAll(() => { jest.useFakeTimers(); }); // saat dosya boyunca tek (son kaydırma anı modülde tutulur)
afterAll(() => { jest.useRealTimers(); });
beforeEach(() => {
  running = { is_active: false };
  jest.spyOn(console, "error").mockImplementation(() => {});
  (globalThis as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
    const path = String(url).replace("http://127.0.0.1:8000/api", "");
    sent.push(path);
    const body = path === "/session/active" ? running : path === "/hardware/emergency_stop" ? { confirmed: true, status: "success" } : { status: "success" };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  });
  ekranEni(1280, 800);
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  jest.restoreAllMocks();
});
const draw = async (el: React.ReactElement) => { await s.ciz(el); await pass(SETTLE_MS); sent.length = 0; };

it("Kontrol'ün «TÜM BOBİNLER» ACİL DURDUR'u dört durdurma isteğini gönderir, bir kez", async () => {
  mockSnap = snap(false);
  await draw(<ControlScreen />);
  await tapWhileScrolling(byId("kontrol-acil-durdur-tum"));
  expect(stops()).toEqual(EMERGENCY);
});

it("Kontrol'ün Manuel «Durdur»u çalışan bobini durdurur", async () => {
  mockSnap = snap(false);
  await draw(<ControlScreen />);
  await s.testIdTikla("kontrol-sekme-manual");
  await pass(SETTLE_MS);
  sent.length = 0;
  await tapWhileScrolling(byId("kontrol-durdur"));
  expect(stops().length).toBeGreaterThan(0);
});

it("Hazır ayar sekmesinde süren seansın «Seansı durdur»u seansı durdurur", async () => {
  mockSnap = snap(true);
  running = { is_active: true, db_session_id: 7, duration_minutes: 10, elapsed_sec: 30, mode: "Manuel", frequency: 40, intensity: 1 };
  await draw(<ControlScreen />);
  await s.testIdTikla("kontrol-sekme-automatic");
  await pass(SETTLE_MS);
  sent.length = 0;
  await tapWhileScrolling(byId("kontrol-seans-suruyor-durdur"));
  expect(stops()).toContain("/session/stop");
});

it("Ana Ekran'ın ACİL DURDUR'u dört durdurma isteğini gönderir, bir kez", async () => {
  mockSnap = snap(false);
  await draw(<DashboardScreen />);
  await tapWhileScrolling(byId("ana-acil-durdur"));
  expect(stops()).toEqual(EMERGENCY);
});
