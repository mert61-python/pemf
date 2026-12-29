// Author: mertaygn, cglrgrkn
/**
 * Telefonda süren seansın kalan süresi (tasarım s. 177 öneri 3) ekranın adını KESMEZ: dar telefonda ya da yazı büyütülmüşken süre çipi
 * başlığın altındaki satıra iner. GERÇEK: AppShell, SessionChip, useResponsive. Sahte: bağlamlar, pencere ölçüsü.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], patient: { name: "Pamuk" }, activeTreatment: { isActive: true, durationSec: 600, elapsedSec: 60 } },
    connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(),
  }),
}));
let mockMode: string | null = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

let size: jest.SpyInstance;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
beforeEach(() => { size = jest.spyOn(require("react-native"), "useWindowDimensions"); });
afterEach(() => { size.mockRestore(); mockMode = "veterinarian"; });

const chipPlace = (width: number, fontScale: number) => {
  size.mockReturnValue({ width, height: 800, scale: 2, fontScale });
  const u = render(<AppShell activeRoute="ai" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  const right = within(u.getByTestId("kabuk-baslik-sag")).queryAllByTestId("kabuk-seans-cipi").length;
  const below = u.queryByTestId("kabuk-baslik-alt");
  const under = below ? within(below).queryAllByTestId("kabuk-seans-cipi").length : 0;
  u.unmount();
  return [right, under];
};

it.each([[390, 1], [412, 1.05]])("telefon %i px, yazı %f kat: çip başlığın sağında", (width, scale) => {
  expect(chipPlace(width, scale)).toEqual([1, 0]);
});

it.each([[320, 1], [360, 1], [375, 1], [389, 1], [412, 1.1], [360, 1.3], [412, 1.3], [412, 2]])("KRİTİK: telefon %i px, yazı %f kat: çip alttaki satırda, ekranın adı kesilmez", (width, scale) => {
  expect(chipPlace(width, scale)).toEqual([0, 1]);
});

it("bilgisayarda yazı büyüklüğü çipi yerinden oynatmaz", () => {
  expect(chipPlace(1440, 2)).toEqual([1, 0]);
});

it("KRİTİK: başka ekrandayken kalan süreye dokunmak süren seansın ekranını açar", () => {
  size.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
  const go = jest.fn();
  const u = render(<AppShell activeRoute="ai" onRouteChange={go}><Text>içerik</Text></AppShell>);
  fireEvent.press(u.getByTestId("kabuk-seans-cipi"));
  expect(go.mock.calls).toEqual([["control"]]);
});

it("menüde olmayan ekran ve seçilmemiş profil kabuğu düşürmez: içerik çizilir, profil düğmesi yok", () => {
  size.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
  mockMode = null;
  const u = render(<AppShell activeRoute={"menude-yok" as never} onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  expect(u.getByText("içerik")).toBeTruthy();
  expect(u.queryByLabelText("Profil değiştir")).toBeNull();
});
