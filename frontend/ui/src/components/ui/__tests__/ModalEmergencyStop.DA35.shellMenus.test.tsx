// Author: mertaygn, cglrgrkn
/**
 * DA-35 (K-d53; Y221) — telefonda kabuğun üç penceresi (profil menüsü · "Daha fazla" · bildirimler) ve eşleştirme rehberi sürüşte KAPANMAZ:
 * menüler gezinme yoludur, rehber kopan cihaza dönüş yoludur. Kabuğun ACİL DURDUR'u bu ayrı pencerelerin ALTINDA kalıyordu → her biri kendi
 * çubuğunu çizer; alttan açılan sayfanın son satırı çubuğun altında kalmaz. Web'de ikinci çubuk çizilmez.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockCubuk = jest.fn();
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: object) => {
    mockCubuk(p);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { View } = require("react-native");
    return <View testID="acil-durdur" />;
  },
}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockKisa = false;
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => ({ ...require("@/hooks/__tests__/responsiveMock").sahteTelefon({ width: 360, contentWidth: 312 }), isShort: mockKisa }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true,
  }),
}));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "a@b.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, AUTO_LOCK_MS: 600000 }));

import React from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { AppShell } from "@/components/ui/AppShell";
import { spacing } from "@/theme/tokens";

const T = (k: string) => i18n.t(k as never) as unknown as string;
type Cizim = ReturnType<typeof render>;
const kabuk = async () => {
  const u = render(<AppShell activeRoute="patients" title="B" subtitle="S" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  await act(async () => {});
  return u;
};
const cubukSayisi = (u: Cizim) => u.queryAllByTestId("acil-durdur").length;
const yukseklikBildir = (h: number) => act(() => mockCubuk.mock.lastCall![0].onYukseklik?.(h));
const asilOS = Platform.OS;
const platform = (os: string) => Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
beforeEach(() => {
  mockCubuk.mockClear();
  mockKisa = false;
});
afterEach(() => platform(asilOS));

const MENULER: [string, (u: Cizim) => Parameters<typeof fireEvent.press>[0]][] = [
  ["profil menüsü", (u) => u.getByLabelText("Profil değiştir")],
  ["Daha fazla", (u) => u.getByTestId("menu-daha-fazla")],
  ["bildirimler", (u) => u.getByLabelText(/^Bildirim/)],
];

it.each(MENULER)("KRİTİK (telefon): %s açıkken pencerenin kendi ACİL DURDUR'u var; web'de kabuğunki yeter", async (_ad, dugme) => {
  const u = await kabuk();
  const once = cubukSayisi(u);
  await act(async () => void fireEvent.press(dugme(u)));
  expect(cubukSayisi(u)).toBe(once + 1);
  u.unmount();
  platform("web");
  const w = await kabuk();
  const webOnce = cubukSayisi(w);
  await act(async () => void fireEvent.press(dugme(w)));
  expect(cubukSayisi(w)).toBe(webOnce);
});

const sayfaPayi = (u: Cizim) => {
  let d = u.getByText(T("kabuk.menu.digerEkranlar")).parent;
  while (d && StyleSheet.flatten(d.props.style)?.maxHeight === undefined) d = d.parent;
  return Number(StyleSheet.flatten(d!.props.style).paddingBottom);
};
it("KRİTİK SIRA: çubuk sonradan çizilince 'Daha fazla' sayfasının son satırı üstünde kalır; kaybolunca pay geri alınır", async () => {
  const u = await kabuk();
  await act(async () => void fireEvent.press(u.getByTestId("menu-daha-fazla")));
  const bos = sayfaPayi(u);
  yukseklikBildir(64);
  expect(sayfaPayi(u)).toBe(bos + 64 + spacing.md);
  yukseklikBildir(0);
  expect(sayfaPayi(u)).toBe(bos);
});

it("KRİTİK: eşleştirme rehberi sürüşte açık kalır, kendi ACİL DURDUR'unu çizer; kısa ekranda dar; içeriği çubuğun altında kalmaz", async () => {
  mockKisa = true;
  const u = render(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
  await act(async () => {});
  expect([cubukSayisi(u), mockCubuk.mock.lastCall![0].compact]).toEqual([1, true]);
  yukseklikBildir(50);
  let d = u.getByTestId("eslesme-rehberi-kaydirici").parent;
  while (d && StyleSheet.flatten(d.props.style)?.maxHeight === undefined) d = d.parent;
  expect(StyleSheet.flatten(d!.props.style).paddingBottom).toBe(50 + spacing.md);
});
