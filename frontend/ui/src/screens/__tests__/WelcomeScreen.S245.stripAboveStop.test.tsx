// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #8 — telefonda profil ekranına dönünce süren seansın satırı (hasta + kalan süre) sayfanın sonunda, yüzen ACİL DURDUR'un arkasında kalıyordu.
 * Telefonda satır düğmenin hemen üstünde durur, sayfayla kaymaz; kartlar yerinden oynamaz (INC-A-67), son kart da altında kalmaz.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
let mockGiveHeight: (h: number) => void = () => {};
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: ({ onYukseklik }: { onYukseklik: (h: number) => void }) => { mockGiveHeight = onYukseklik; return null; } }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));
let mockPhone = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockPhone ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ tier: "pro", research: true }) }));

import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const live = (isActive: boolean) => ({
  snapshot: { coils: [], stm: "online", patient: { name: "Boncuk" }, activeTreatment: { isActive, durationSec: 1200, elapsedSec: 300 } },
  wsConnected: true, telemetryStale: false, haveRealData: true, donanimBelirsiz: false,
});
const STRIP = "karsilama-seans-suruyor";
const DOCK = "karsilama-seans-yeri";
type View = ReturnType<typeof render>;
const inScroll = (u: View) => within(u.UNSAFE_getByType(ScrollView)).queryByTestId(STRIP) !== null;
const endSpace = (u: View) => StyleSheet.flatten(u.UNSAFE_getByType(ScrollView).props.contentContainerStyle).paddingBottom as number;

beforeEach(() => { [mockPhone, mockLive] = [true, live(false)]; });

it("KRİTİK SIRA: telefonda seans bilgisi sonradan gelince satır ACİL DURDUR'un üstünde durur; düğmenin boyu gelince yukarı çıkar; sayfa altına yer bırakır", () => {
  const u = render(<WelcomeScreen />);
  const before = endSpace(u);
  expect(u.queryAllByTestId(DOCK).length).toBe(0);
  mockLive = live(true);
  u.rerender(<WelcomeScreen />);
  expect([u.queryAllByTestId(STRIP).length, inScroll(u)]).toEqual([1, false]);
  const bottom = () => StyleSheet.flatten(u.getByTestId(DOCK).props.style).bottom as number;
  expect(bottom()).toBe(20 + STOP_BAR_GAP);
  act(() => mockGiveHeight(64));
  expect(bottom()).toBe(20 + STOP_BAR_GAP + 64 + STOP_BAR_GAP);
  act(() => { fireEvent(u.getByTestId(DOCK), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 358, height: 70 } } }); });
  expect(endSpace(u)).toBeGreaterThanOrEqual(before + 64 + 70);
  mockLive = live(false);
  u.rerender(<WelcomeScreen />);
  act(() => mockGiveHeight(0));
  expect([u.queryAllByTestId(DOCK).length, endSpace(u)]).toEqual([0, before]);
});

it("bilgisayarda satır kartların altında, sayfanın içinde kalır", () => {
  [mockPhone, mockLive] = [false, live(true)];
  const u = render(<WelcomeScreen />);
  expect([u.queryAllByTestId(DOCK).length, inScroll(u)]).toEqual([0, true]);
});
