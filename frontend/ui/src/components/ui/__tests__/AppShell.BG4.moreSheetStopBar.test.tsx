// Author: mertaygn, cglrgrkn
/**
 * BG4 (V21) — telefon tarayıcısında seans sürerken açılan "Daha Fazla" sayfasının son satırları yüzen ACİL DURDUR çubuğunun ALTINDA kalıyordu
 * (web'de çubuk her pencerenin üstünde durur, sayfa ona yer ayırmıyordu). Sayfa çubuğun ölçülen yüksekliği kadar yer ayırır; çubuğun yeri ve boyu
 * DEĞİŞMEZ. Ekranın kendi düğmesi açılan pencerenin arkasında kalınca yüzen çubuk gösterilir (basılabilir durdurma hiç kaybolmaz).
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockBar = jest.fn();
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: object) => {
    mockBar(p);
    return null;
  },
}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon({ width: 390, contentWidth: 342 }),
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
import { Platform, StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AppShell } from "@/components/ui/AppShell";
import { KendiDurdurmaIsareti } from "@/components/ui/KendiDurdurmaKontrolu";
import { spacing } from "@/theme/tokens";

const T = (k: string) => i18n.t(k as never) as unknown as string;
type Drawn = ReturnType<typeof render>;
const realOS = Platform.OS;
const setPlatform = (os: string) => Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
const shell = async (ownButton = false) => {
  const u = render(<AppShell activeRoute="patients" title="B" subtitle="S" onRouteChange={jest.fn()}>{ownButton ? <KendiDurdurmaIsareti /> : null}</AppShell>);
  await act(async () => {});
  return u;
};
/** Kabuğun yüzen çubuğu (alt menünün üstünde durduğu için `bottomOffset` taşıyan). */
const floatingBar = () => [...mockBar.mock.calls].reverse().map((c) => c[0]).find((p) => p.bottomOffset !== undefined);
const reportHeight = (h: number) => act(() => floatingBar().onYukseklik?.(h));
const press = async (el: Parameters<typeof fireEvent.press>[0]) => act(async () => void fireEvent.press(el));
const sheetSpace = (u: Drawn) => {
  let d = u.getByText(T("kabuk.menu.digerEkranlar")).parent;
  while (d && StyleSheet.flatten(d.props.style)?.maxHeight === undefined) d = d.parent;
  return Number(StyleSheet.flatten(d!.props.style).paddingBottom);
};
beforeEach(() => mockBar.mockClear());
afterEach(() => setPlatform(realOS));

it("KRİTİK (web, telefon): sayfanın son satırı yüzen çubuğun üstünde biter; çubuk kalkınca pay geri alınır; çubuğun yeri değişmez", async () => {
  setPlatform("web");
  const u = await shell();
  await press(u.getByTestId("menu-daha-fazla"));
  const empty = sheetSpace(u);
  const offset = floatingBar().bottomOffset;
  reportHeight(64);
  // Çubuk pencerenin altından `alt pay + güvenli alan + boşluk`ta başlar; güvenli alan sayfanın kendi payında zaten var.
  expect(sheetSpace(u)).toBe(empty + offset + spacing.md + 64);
  expect(floatingBar().bottomOffset).toBe(offset);
  reportHeight(0);
  expect(sheetSpace(u)).toBe(empty);
});

it("KRİTİK SIRA (geç gelen ölçü): çubuk sayfa açılmadan önce ölçüldüyse de sayfa yer ayırır", async () => {
  setPlatform("web");
  const u = await shell();
  reportHeight(48);
  const offset = floatingBar().bottomOffset;
  await press(u.getByTestId("menu-daha-fazla"));
  expect(sheetSpace(u)).toBeGreaterThanOrEqual(offset + spacing.md + 48);
});

it("telefon uygulamasında kabuğun (pencerenin arkasındaki) çubuğu sayfada yer AYIRMAZ — pencerenin kendi çubuğu ayırır", async () => {
  const u = await shell();
  await press(u.getByTestId("menu-daha-fazla"));
  const empty = sheetSpace(u);
  reportHeight(64);
  expect(sheetSpace(u)).toBe(empty);
});

const MENUS: [string, (u: Drawn) => Parameters<typeof fireEvent.press>[0]][] = [
  ["Daha fazla", (u) => u.getByTestId("menu-daha-fazla")],
  ["profil menüsü", (u) => u.getByLabelText(T("kabuk.profil.degistirEtiketi"))],
  ["bildirimler", (u) => u.getByLabelText(T("kabuk.bildirim.baslik"))],
];
it.each(MENUS)("KRİTİK (web): ekranın kendi düğmesi %s penceresinin arkasında kalınca yüzen çubuk gösterilir", async (_name, button) => {
  setPlatform("web");
  const u = await shell(true);
  expect(floatingBar().gizle).toBe(true);
  await press(button(u));
  expect(floatingBar().gizle).toBe(false);
});

it("telefon uygulamasında ekranın kendi düğmesi varken kabuğun çubuğu gizli kalır (pencere kendi çubuğunu çizer)", async () => {
  const u = await shell(true);
  await press(u.getByTestId("menu-daha-fazla"));
  expect(floatingBar().gizle).toBe(true);
});
