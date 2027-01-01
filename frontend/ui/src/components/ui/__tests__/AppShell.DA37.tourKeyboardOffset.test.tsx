// Author: mertaygn, cglrgrkn
/**
 * DA-37 (INC-A-70, PLT-6) — telefonda tanıtım bandı kabuğu aşağı iter; eskiden kabuk bant kadar az yükseliyor, yazılan kutu klavyenin altında
 * kalıyordu. Pay artık pencerenin altından ölçülür (`KeyboardRoom`): bant ne olursa olsun klavyenin yüksekliği kadardır.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon({}),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { activeTreatment: { isActive: false }, coils: [], notifications: [], system: {} }, wsConnected: true, connectionQuality: "live",
    haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(),
    refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { Keyboard, StyleSheet, Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { TopBandHeightContext } from "@/tutorial/topBandHeight";

const Agac = ({ bant }: { bant: number }) => (
  <TopBandHeightContext.Provider value={bant}>
    <AppShell activeRoute="patients" onRouteChange={jest.fn()}><Text>icerik</Text></AppShell>
  </TopBandHeightContext.Provider>
);

it("KRİTİK SIRA: klavye payı tanıtım bandından bağımsız; klavye kapalıyken ve kapanınca 0", async () => {
  const listeners: Record<string, ((e?: object) => void)[]> = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: () => void) => {
    (listeners[name] ||= []).push(f);
    return { remove: jest.fn() };
  }) as never);
  const u = render(<Agac bant={0} />);
  await act(async () => {});
  const room = () => StyleSheet.flatten(u.getByTestId("kabuk-alan").props.style).paddingBottom ?? 0;
  expect(room()).toBe(0);
  act(() => listeners.keyboardWillShow.forEach((f) => f({ endCoordinates: { height: 336 } })));
  expect(room()).toBe(336);
  u.rerender(<Agac bant={230} />);
  expect(room()).toBe(336);
  act(() => listeners.keyboardWillHide.forEach((f) => f()));
  expect(room()).toBe(0);
});
