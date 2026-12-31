// Author: mertaygn, cglrgrkn
/**
 * C15 (Y792) · HASTA GÜVENLİĞİ — Android telefonda sayfa savrulup kendi kendine kayarken durdurma düğmesine yapılan ilk dokunuş yutuluyordu.
 * Gerçek olanlar: `AppShell`, `GlobalEmergencyStop`, `DashboardScreen`, seans kartı, yuva ve kayan dokunuş. Sahte olan: canlı veri, ağ, ölçü ve
 * React Native'in olay sırası (kaynaktan: `touchStart` + aynı anda `touchCancel` + `scrollBeginDrag` … `scrollEndDrag`).
 */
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
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockSession = {
  isActive: true, treatment: { mode: "Manuel", frequencyHz: 87, intensityMt: 1, durationSec: 1800 }, elapsedSec: 180, remainingSec: 1620, loading: false, sessionStopping: false, stopping: false, error: null, lastError: () => null,
  durdurmaTeyitsiz: () => false, dbSessionId: 1, seansNesli: 1, benimse: jest.fn(),
  startSession: jest.fn(), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(async () => undefined),
};
jest.mock("@/hooks/useSessionControl", () => ({ useSessionControl: () => mockSession }));
let mockSnap: any;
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

import React from "react";
import { Platform, ScrollView, View } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { ownStopTargets } from "@/components/ui/ownStops";
import { DashboardScreen } from "@/screens/DashboardScreen";

const bobin = (id: number, running: boolean) => ({
  id, running, connected: true, frequencyHz: running ? 87 : 0, dutyCycle: running ? 40 : 0,
  magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, measuredFields: [],
});
const SEANS = {
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 87, intensityMt: 1, remainingMin: 27, elapsedSec: 180, durationSec: 1800 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 1)).concat([bobin(8, false)]),
  notifications: [], system: {},
};

import { kritikMetin } from "@/i18n/critical";

const FLOATING = /ACİL DURDUR \(1 bobin\)/;
const OWN = () => kritikMetin("guvenlik.acilDurdur.erisimEtiketi");
const os = Platform.OS;
/** Seans kartının «Durdur»u (16, 300) – (186, 352) arasında; öteki öğeler ölçüsüz. */
function measures() {
  const proto = (View as any).prototype;
  jest.spyOn(proto, "measure").mockImplementation(function (this: any, cb: any) {
    if (this.props?.accessibilityLabel === "Seansı durdur") cb(0, 0, 170, 52, 16, 300);
  });
  jest.spyOn(proto, "measureInWindow").mockImplementation(function (this: any, cb: any) {
    if (this instanceof (ScrollView as any)) cb(0, 88, 384, 736);
    else cb(16, 2000, 352, 52);
  });
}
async function open(platform: typeof Platform.OS) {
  Platform.OS = platform;
  const u = render(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><DashboardScreen /></AppShell>);
  await act(async () => {});
  const area = u.UNSAFE_root.findAll((n: any) => typeof n.props.onScroll === "function" && typeof n.props.onContentSizeChange === "function")[0];
  return { u, area };
}
/** Kayan sayfaya basıp kıpırdatmadan kaldırır. */
async function tapWhileCoasting(area: any, x: number, y: number) {
  const touch = (n: number) => ({ nativeEvent: { timestamp: n, pageX: x, pageY: y, touches: [{}] } });
  const scroll = { nativeEvent: { contentOffset: { x: 0, y: 640 }, velocity: { x: 0, y: 0 } } };
  await act(async () => {
    area.props.onTouchStart?.(touch(50));
    area.props.onTouchCancel?.(touch(50));
    area.props.onScrollBeginDrag?.(scroll);
    area.props.onScrollEndDrag?.(scroll);
  });
}

beforeEach(() => {
  mockSnap = SEANS;
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  measures();
});
afterEach(() => { Platform.OS = os; jest.restoreAllMocks(); });

it("KRİTİK (Android): ekranın ACİL DURDUR'u kaydırılan alanın dışında, tek ve hep görünür; kayan çubuk yok; basınca durdurur", async () => {
  const { u, area } = await open("android");
  const slot = within(u.getByTestId("kabuk-acil-durdur-yuvasi"));
  expect(u.getAllByLabelText(OWN())).toHaveLength(1);
  expect(area.findAll((n: any) => n.props.testID === "ana-acil-durdur")).toHaveLength(0);
  expect(u.queryByText(FLOATING)).toBeNull();
  fireEvent.press(slot.getByLabelText(OWN()));
  expect(mockSession.emergencyStop).toHaveBeenCalledTimes(1);
});

it("Android: kısa ileti yuvadaki ACİL DURDUR'un da yerini bilir, üstüne inmez (kart + yuva)", async () => {
  const { u } = await open("android");
  expect(ownStopTargets()).toHaveLength(2);
  u.unmount();
  expect(ownStopTargets()).toHaveLength(0);
});

it("KRİTİK (Android) SIRA: cihaz durunca yuva boşalır, yeniden sürünce düğme geri gelir", async () => {
  const { u } = await open("android");
  const draw = () => act(async () => { u.rerender(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><DashboardScreen /></AppShell>); });
  mockSnap = { ...SEANS, activeTreatment: { ...SEANS.activeTreatment, isActive: false }, coils: SEANS.coils.map((c) => ({ ...c, running: false })) };
  await draw();
  expect(u.queryByTestId("kabuk-acil-durdur-yuvasi")).toBeNull();
  mockSnap = SEANS;
  await draw();
  expect(u.queryByTestId("kabuk-acil-durdur-yuvasi")).not.toBeNull();
});

it("KRİTİK (Android): sayfa kayarken seans kartının «Durdur»una ilk dokunuş seansı bir kez durdurur; düğmenin dışına dokunuş durdurmaz", async () => {
  const { u, area } = await open("android");
  expect(u.getAllByLabelText("Seansı durdur")).toHaveLength(1); // düzenek: kart çizili
  await tapWhileCoasting(area, 100, 600);
  expect(mockSession.stopSession).not.toHaveBeenCalled();
  await tapWhileCoasting(area, 100, 320);
  expect(mockSession.stopSession).toHaveBeenCalledTimes(1);
  expect(mockSession.emergencyStop).not.toHaveBeenCalled();
});

it("KARŞIT (öteki platform): düğme eskisi gibi sayfanın içinde; dokunuş dinleyicisi yok", async () => {
  const { u, area } = await open("ios");
  expect(u.queryByTestId("kabuk-acil-durdur-yuvasi")).toBeNull();
  expect(area.findAll((n: any) => n.props.testID === "ana-acil-durdur").length).toBeGreaterThan(0);
  expect(area.props.onTouchCancel).toBeUndefined();
});
