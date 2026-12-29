// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-3 — bilgisayarda bildirim balonu üst ortada çıkıyor, ekranın adını yarıda kesiyor, kalan sürenin ve düğmelerin üstüne biniyordu.
 * SÖZLEŞME: kabuk üst çubuktaki düğmesiz sol bloğu (ekranın adı) ölçüp bildirir; balon o blokta, sağa yaslı ve çubuğun yüksekliğinde
 * ortalı durur (bloğun dışına taşmaz). Ölçü geç gelirse görünen balon da taşınır. KARŞIT: telefonda ve kabuk yokken yer değişmez · blok dar,
 * ileti uzunsa eski geniş yerinde kalır (aşağı uzayıp ACİL DURDUR'un üstüne inmez) · dokunuşu geçirir.
 * GERÇEK: ToastProvider, AppShell. Sahte: bağlamlar, pencere ölçüsü.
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
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 30, bottom: 0, left: 10, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], patient: null, activeTreatment: null }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { useSubPage } from "@/context/SubPageContext";
import { getDesign } from "@/theme/design";
import { shellSidebarWidth } from "@/theme/layout";
import { spacing } from "@/theme/tokens";
import { TopBandHeightContext } from "@/tutorial/topBandHeight";

const SHORT = "Boncuk için seans başladı · 2 dk";
const LONG = "Bağlantı koptu. ".repeat(12);
const EDGE = getDesign({ phone: false, owner: false, large: false }).layout.edge;

let show: ReturnType<typeof useToast>["showToast"];
function Reader() {
  show = useToast().showToast;
  return null;
}
const back = jest.fn();
function SubPageScreen() {
  useSubPage("Yedek ve veri saklama", back);
  return null;
}

let size: jest.SpyInstance;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
beforeEach(() => { size = jest.spyOn(require("react-native"), "useWindowDimensions"); });
afterEach(() => size.mockRestore());

const App = ({ shell = true, band = 0, child = <Text>içerik</Text> }: { shell?: boolean; band?: number; child?: React.ReactNode }) => (
  <ToastProvider>
    <Reader />
    <TopBandHeightContext.Provider value={band}>
      {shell ? <AppShell activeRoute="control" onRouteChange={jest.fn()}>{child}</AppShell> : null}
    </TopBandHeightContext.Provider>
  </ToastProvider>
);
function open(width: number, props: React.ComponentProps<typeof App> = {}) {
  size.mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
  return render(<App {...props} />);
}
/** Üst çubuk 64 px: ekranın adı 32 px, dikeyde ortada (jest yerleşimi kendisi ölçmez). */
const measure = (width: number) =>
  fireEvent(screen.getByTestId("kabuk-baslik-sol"), "layout", { persist: jest.fn(), nativeEvent: { layout: { x: 0, y: 16, width, height: 32 } } });

type Node = { parent: Node | null; props: { style?: unknown; pointerEvents?: string } };
function place(message = SHORT) {
  for (let n = screen.getByText(message.trim()) as unknown as Node | null; n; n = n.parent) {
    const st = StyleSheet.flatten(n.props.style as never) as Record<string, number | string> | undefined;
    if (st?.position === "absolute") return { ...st, pointerEvents: n.props.pointerEvents };
  }
  throw new Error("balon kabı bulunamadı");
}
const toast = (message = SHORT) => act(() => { show(message, "success"); });
const OLD = { top: 30 + spacing.md, right: spacing.md, alignItems: "center" };

it("KRİTİK: bilgisayarda balon ekranın adının bloğunda, sağa yaslı; düğmelerin ve kalan sürenin olduğu sağ bloğa geçmez", () => {
  open(1366);
  measure(586);
  toast();
  const st = place();
  expect(st).toMatchObject({ left: 10 + shellSidebarWidth("sidebar", 1366) + EDGE, width: 586, top: 30, minHeight: 64, alignItems: "flex-end", justifyContent: "center", pointerEvents: "box-none" });
  expect(st).not.toHaveProperty("right");
});

it("KRİTİK: ölçü sonradan gelirse ya da değişirse ekrandaki balon da taşınır", () => {
  open(1366);
  toast();
  expect(place()).toMatchObject(OLD);
  measure(586);
  expect(place()).toMatchObject({ width: 586 });
  measure(560);
  expect(place()).toMatchObject({ width: 560 });
});

it("tanıtım bandı kabuğu aşağı itince balon da iner", () => {
  open(1366, { band: 90 });
  measure(586);
  toast();
  expect(place()).toMatchObject({ top: 120 });
});

it("alt sayfanın geri oku örtülmez", () => {
  open(1366, { child: <SubPageScreen /> });
  measure(586);
  toast();
  const arrow = getDesign({ phone: false, owner: false, large: false }).control.min;
  expect(place()).toMatchObject({ left: 10 + shellSidebarWidth("sidebar", 1366) + EDGE + arrow, width: 586 - arrow });
});

it("dar blokta (tablet) iki satıra sığan ileti çubukta durur; KARŞIT: uzunu eski geniş yerinde kalır", () => {
  open(800);
  measure(300);
  toast();
  expect(place()).toMatchObject({ width: 300 });
  toast(LONG);
  expect(place(LONG)).toMatchObject(OLD);
});

it("geniş blokta uzun ileti de çubuktan başlar (genişliği zaten aynı)", () => {
  open(1366);
  measure(586);
  toast(LONG);
  expect(place(LONG)).toMatchObject({ width: 586 });
});

it("KARŞIT: telefonda ölçü bildirilse de balon alttadır", () => {
  open(390);
  measure(250);
  toast();
  const st = place() as { bottom?: number };
  expect(st).not.toHaveProperty("top");
  expect(st.bottom).toBeGreaterThan(0);
});

it("KARŞIT: kabuk kapanınca (çıkış) balon eski yerine döner", () => {
  const u = open(1366);
  measure(586);
  u.rerender(<App shell={false} />);
  toast();
  expect(place()).toMatchObject(OLD);
});
