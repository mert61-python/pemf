// Author: mertaygn, cglrgrkn
/**
 * GI3 GB-B4 karşıt kolu: yerel (native) RN `sticky` desteklemez — Ana Ekran düğmesi orada AKIŞTA (yapışkan stil YOK, APK derlenmiyor;
 * yine de yerel yapı bozulmasın). Kabuk içinde A-51 aynen: Ana Ekran kendi düğmesini çizerken kayan ACİL DURDUR GİZLİ (tek düğme),
 * düğme çizilmeyince kayan düğme geri gelir. Web kapısı: DashboardScreen.GI3_GBB4.yapiskanAcilDurdur.web.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "android";
  return RN;
});
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live",
    haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(),
    refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import { render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { AppShell } from "@/components/ui/AppShell";
import { kendiDugmeGorunurOlcusu } from "@/components/ui/__tests__/gorunurAlanOlcusu";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";

const bobin = (id: number, running: boolean) => ({
  id, running, connected: true, frequencyHz: running ? 100 : 0, dutyCycle: running ? 40 : 0,
  magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, measuredFields: [],
});
const snap = (running: boolean) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline", patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, running && i === 1)),
  notifications: [], system: {},
});
const kabuk = () => (
  <AppShell activeRoute="dashboard" title="T" subtitle="" onRouteChange={jest.fn()}>
    <DashboardScreen />
  </AppShell>
);

let hataSus: jest.SpyInstance;
beforeEach(() => {
  hataSus = jest.spyOn(console, "error").mockImplementation(() => undefined);
  // UX-098: bu kapı Ana Ekran düğmesinin GÖRÜNÜR alanda olduğu senaryoyu ölçer (görünmeyen: AppShell.UX098.anaEkranAcilDurdur).
  kendiDugmeGorunurOlcusu();
});
afterEach(() => {
  hataSus.mockRestore();
  jest.restoreAllMocks();
});

it("yerelde yapışkan stil YOK (akışta), düğme çizilir; kabukta TEK durdurma kontrolü (kayan düğme A-51 ile gizli)", () => {
  expect(YAPISKAN_ACIL_DURDUR).toBeNull();
  mockSnap = snap(true);
  const u = render(kabuk());
  expect(u.queryAllByLabelText(/acil durdur/i)).toHaveLength(1);
  expect(u.queryByText(/ACİL DURDUR \(1 bobin\)/)).toBeNull(); // görünen tek düğme Ana Ekran'ınki
  const stil = StyleSheet.flatten(u.getByLabelText("Acil durdur").props.style) as Record<string, unknown>;
  expect(stil.position).toBeUndefined();
  expect(stil.backgroundColor).toBe("#7f1d1d");
});

it("karşıt: bobin çalışmıyorken Ana Ekran düğme çizmez ve işaret takmaz — kabuk kuralı aynen (boşta kayan düğme de yok)", () => {
  mockSnap = snap(false);
  const u = render(kabuk());
  expect(u.queryAllByLabelText(/acil durdur/i)).toHaveLength(0);
});
