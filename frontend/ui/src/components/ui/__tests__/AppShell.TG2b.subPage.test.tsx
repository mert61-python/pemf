// Author: mertaygn, cglrgrkn
/**
 * Telefonda ekranın alt sayfası (tasarım s. 149–150): üst çubukta alt sayfanın adı ve "←"; "←", geri tuşu ve açık ekranın menüdeki adı
 * alt sayfadan o ekrana döner, uygulamanın ana ekranına ya da dışarı ATLAMAZ. GERÇEK: AppShell, useBackKey, useSubPage. Sahte: bağlamlar.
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
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React, { useState } from "react";
import { BackHandler, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { useBackTarget, useSubPage } from "@/context/SubPageContext";
import type { RouteKey } from "@/types/domain";

let listeners: (() => boolean | null | undefined)[] = [];
beforeEach(() => {
  listeners = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, run) => {
    listeners.push(run as () => boolean);
    return { remove: () => { listeners = listeners.filter((x) => x !== run); } };
  });
});
afterEach(() => jest.restoreAllMocks());
const systemBack = () => act(() => { listeners.slice().reverse().some((run) => run() === true); });

/** Ayarlar gibi bir ekran: "aç" alt sayfayı açar. */
function Screen({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  useSubPage(open ? name : null, () => setOpen(false));
  return <Text onPress={() => setOpen(true)}>{open ? "alt sayfa" : "ana sayfa"}</Text>;
}
const show = (route: RouteKey, name = "Yedek ve veri saklama") => {
  const go = jest.fn();
  render(<AppShell activeRoute={route} onRouteChange={go}><Screen name={name} /></AppShell>);
  return go;
};
const openPage = () => fireEvent.press(screen.getByText("ana sayfa"));
const heading = () => screen.getAllByRole("header")[0].props.children;

it("üst çubuk alt sayfanın adını ve adlı bir '←' düğmesini gösterir; '←' ekrana döndürür", () => {
  const go = show("settings");
  expect([heading(), screen.queryByTestId("kabuk-geri") === null]).toEqual(["Ayarlar", true]);
  openPage();
  expect(heading()).toBe("Yedek ve veri saklama");
  fireEvent.press(screen.getByLabelText("Geri"));
  expect([heading(), screen.queryByText("ana sayfa") === null, screen.queryByTestId("kabuk-geri") === null]).toEqual(["Ayarlar", false, true]);
  expect(go).not.toHaveBeenCalled();
});

it("KRİTİK: geri tuşu önce alt sayfayı kapatır, ikinci basış ana ekrana döner", () => {
  const go = show("settings");
  openPage();
  systemBack();
  expect([screen.queryByText("ana sayfa") === null, go.mock.calls]).toEqual([false, []]);
  systemBack();
  expect(go.mock.calls).toEqual([["dashboard"]]);
});

it("KRİTİK: adını kendi satırında yazan alt sayfada (AI modülü) geri tuşu ve menüdeki adı listeye döner; üst çubuk değişmez (2.4.5 #21)", () => {
  const Hub = () => {
    const [open, setOpen] = useState(false);
    useBackTarget(open, () => setOpen(false));
    return <Text onPress={() => setOpen(true)}>{open ? "alt sayfa" : "ana sayfa"}</Text>;
  };
  const go = jest.fn();
  render(<AppShell activeRoute="ai" onRouteChange={go}><Hub /></AppShell>);
  const before = heading();
  openPage();
  expect([heading(), screen.queryByTestId("kabuk-geri")]).toEqual([before, null]);
  systemBack();
  expect([screen.queryByText("ana sayfa") === null, go.mock.calls]).toEqual([false, []]);
  openPage();
  fireEvent.press(screen.getByTestId("menu-ai"));
  expect([screen.queryByText("ana sayfa") === null, go.mock.calls]).toEqual([false, []]);
  systemBack();
  expect(go.mock.calls).toEqual([["dashboard"]]);
});

it("menüde açık ekranın adına yeniden dokunmak alt sayfadan o ekrana döndürür; başka ekranın adı oraya götürür", () => {
  const go = show("settings");
  openPage();
  fireEvent.press(screen.getByTestId("menu-daha-fazla"));
  fireEvent.press(screen.getByTestId("menu-settings"));
  expect([screen.queryByText("ana sayfa") === null, go.mock.calls]).toEqual([false, []]);
  openPage();
  fireEvent.press(screen.getByTestId("menu-patients"));
  expect(go.mock.calls).toEqual([["patients"]]);
});

it("alt menüdeki açık ekranın adı da alt sayfayı kapatır; alt sayfa yokken basış eskisi gibi iletilir", () => {
  const go = show("patients", "Mırnav");
  openPage();
  fireEvent.press(screen.getByTestId("menu-patients"));
  expect([screen.queryByText("ana sayfa") === null, go.mock.calls]).toEqual([false, []]);
  fireEvent.press(screen.getByTestId("menu-patients"));
  expect(go.mock.calls).toEqual([["patients"]]);
});
