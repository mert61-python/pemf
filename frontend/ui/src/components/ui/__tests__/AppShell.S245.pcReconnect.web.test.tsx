/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 — cihazın kendi bilgisayarında bağlantı kopunca «Bağlan» telefon için yazılmış rehberi açıyordu («aynı Wi-Fi'de misiniz», kod kutusu).
 * Orada sunucu aynı bilgisayardadır: düğme doğrudan yeniden dener. Başka bilgisayarın tarayıcısında rehber yine açılır.
 * GERÇEK: AppShell, ShellBand, Button, `backendBuMakinede`, react-native-web. SAHTE: rehberin gövdesi, canlı veri.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "2.4.5" } } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/DevicePairingGuide", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native");
  return { DevicePairingGuide: ({ visible }: { visible: boolean }) => (visible ? <View testID="guide" /> : null) };
});
const mockReconnect = jest.fn();
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "offline", unreadCount: 0, reconnect: mockReconnect }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React, { act } from "react";
import { Text } from "react-native";
import i18n from "i18next";

import { AppShell, RETRY_BUSY_MS } from "@/components/ui/AppShell";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../../context/__tests__/operatorRig";

const T = (k: string) => i18n.t(k as never) as unknown as string;
const firstUrl = serviceConfig.apiBaseUrl;
let s: Sahne;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = () => act(async () => { byId("conn-banner")!.click(); });
const open = (url: string) => {
  serviceConfig.apiBaseUrl = url;
  s = new Sahne();
  return s.ciz(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
};

beforeEach(() => { jest.useFakeTimers(); mockReconnect.mockClear(); });
afterEach(async () => { await s.sok(); jest.useRealTimers(); serviceConfig.apiBaseUrl = firstUrl; });

it("KRİTİK: cihazın kendi ekranında «Bağlan» rehberi açmaz, hemen yeniden dener; beklerken ikinci basış yeni istek yollamaz", async () => {
  await open("http://127.0.0.1:8000");
  expect(byId("conn-banner")!.getAttribute("aria-label")).toBe(T("kabuk.baglanti.yenile"));
  await press();
  expect(mockReconnect).toHaveBeenCalledTimes(1);
  expect(byId("guide")).toBeNull();
  await act(async () => { jest.advanceTimersByTime(RETRY_BUSY_MS - 100); });
  await press();
  expect(mockReconnect).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1000); });
  await press();
  expect(mockReconnect).toHaveBeenCalledTimes(2);
});

it("KRİTİK: başka bilgisayarın tarayıcısında rehber açılır (yeniden dene + kod)", async () => {
  await open("http://192.168.1.20:8000");
  expect(byId("conn-banner")!.getAttribute("aria-label")).toBe(T("kabuk.baglanti.secenekleriAc"));
  await press();
  expect(byId("guide")).toBeTruthy();
  expect(mockReconnect).not.toHaveBeenCalled();
});
