// Author: mertaygn, cglrgrkn
/**
 * DA-51 (INC-A-80) — yan çevrilmiş telefonda seans sürerken yüzen ACİL DURDUR seans kartının "GEÇEN" süresini örtüyordu. Çubuk çizilirken içerik
 * alanı onun üstünde biter; çubuğun yeri, boyu ve görünme koşulu DEĞİŞMEZ. Öteki yerleşimlerde (dik telefon, tablet, masaüstü) pay yok.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockBar = jest.fn();
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: object) => { mockBar(p); return null; } }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 10, left: 30, right: 0 }) }));
let mockLayout: "landscape" | "tablet" | "phone" | "desktop" = "landscape";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return { landscape: () => m.sahteRay({ width: 823, height: 384, isShort: true, isLandscape: true, isLandscapePhone: true }), tablet: () => m.sahteRay(), phone: () => m.sahteTelefon({ isShort: true }), desktop: () => m.sahteMasaustu({ isShort: true }) }[mockLayout]();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "a@b.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, AUTO_LOCK_MS: 600000 }));

let mockTyping = { open: false, lift: 0 };
jest.mock("@/hooks/useKeyboardLift", () => ({ useKeyboardLift: () => mockTyping }));

import React from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { act, render } from "@testing-library/react-native";

import { AppShell } from "@/components/ui/AppShell";
import { spacing } from "@/theme/tokens";

const draw = async () => {
  const u = render(<AppShell activeRoute="control" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  await act(async () => {});
  const contentArea = () => u.UNSAFE_getAllByType(ScrollView).find((s) => s.props.onScroll)!;
  return { space: () => Number(StyleSheet.flatten(contentArea().props.style)?.marginBottom ?? 0) };
};
const bar = () => mockBar.mock.lastCall![0];

it("KRİTİK SIRA: çubuk çizilince içerik çubuğun üstünde biter, çubuk kalkınca alan geri verilir; çubuk rayın sağında kalır", async () => {
  mockLayout = "landscape";
  const u = await draw();
  expect(u.space()).toBe(0);
  const left = bar().sol;
  act(() => bar().onYukseklik(57));
  expect(u.space()).toBe(10 + spacing.md + 57 + spacing.xs);
  expect(bar().sol).toBe(left);
  act(() => bar().onYukseklik(0));
  expect(u.space()).toBe(0);
});

it("KRİTİK (GE-5): yazarken çubuk klavyenin üstünde, içerik alanı çubuk için ayrıca kısalmaz (kalan üç satırlık yer yarıya inerdi)", async () => {
  mockLayout = "landscape";
  mockTyping = { open: true, lift: 180 };
  try {
    const u = await draw();
    act(() => bar().onYukseklik(57));
    expect([u.space(), bar().bottomOffset]).toEqual([0, 180]);
  } finally {
    mockTyping = { open: false, lift: 0 };
  }
});

it.each(["tablet", "phone", "desktop"] as const)("KARŞIT: %s yerleşiminde içerik alanı kısalmaz", async (layout) => {
  mockLayout = layout;
  const u = await draw();
  act(() => bar().onYukseklik(57));
  expect(u.space()).toBe(0);
});
