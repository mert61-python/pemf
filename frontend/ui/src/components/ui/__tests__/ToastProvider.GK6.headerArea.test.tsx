// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-3 — bilgisayarda bildirim balonu üst ortada çıkıyor, ekranın adını yarıda kesiyor, kalan sürenin ve düğmelerin üstüne biniyordu.
 * SÖZLEŞME: kabuk üst çubukta ekranın adından SONRA, sağ bloğun düğmelerinden ÖNCE kalan boşluğu ölçüp bildirir (adı "Yapay zekâ" olan
 * ekranda balon adın son harflerini örtüyordu, GK6c T02); balon orada, sağa yaslı ve çubuğun yüksekliğinde ortalı durur. Ölçü geç gelirse
 * görünen balon da taşınır. İki satıra sığmayan ileti adın sağından pencerenin kenarına kadar yayılır: aşağı uzayıp Durdur'un, sola taşıp adın ya
 * da kenar çubuğundaki ACİL DURDUR'un üstüne inmez. KARŞIT: telefonda ve kabuk yokken yer değişmez · dokunuşu geçirir.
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
const measureBox = (id: string, x: number, width: number) =>
  fireEvent(screen.getByTestId(id), "layout", { persist: jest.fn(), nativeEvent: { layout: { x, y: 16, width, height: 32 } } });
/** Ekranın adı 130 px; `width`: adın bloğu. */
const measure = (width: number, title = 130, x = 0) => {
  measureBox("kabuk-baslik-ad", x, title);
  measureBox("kabuk-baslik-sol", 0, width);
};
const GAP = getDesign({ phone: false, owner: false, large: false }).space.lg;
/** Ekranın adının sol kenarı (kenar çubuğu + pay). */
const titleLeft = (width: number, kind: "sidebar" | "rail" = "sidebar") => 10 + shellSidebarWidth(kind, width) + EDGE;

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

it("KRİTİK: bilgisayarda balon ekranın adından sonra başlar, sağa yaslı; düğmelerin ve kalan sürenin olduğu sağ bloğa geçmez", () => {
  open(1366);
  measure(586);
  toast();
  const st = place();
  expect(st).toMatchObject({ left: titleLeft(1366) + 130 + GAP, width: 586 - 130 - GAP, top: 30, minHeight: 64, alignItems: "flex-end", justifyContent: "center", pointerEvents: "box-none" });
  expect(st).not.toHaveProperty("right");
});

it("KRİTİK: ölçü sonradan gelirse ya da değişirse ekrandaki balon da taşınır", () => {
  open(1366);
  toast();
  expect(place()).toMatchObject(OLD);
  measureBox("kabuk-baslik-sol", 0, 586);
  expect(place()).toMatchObject(OLD); // adın ölçüsü gelmeden yeri bilinmez
  measureBox("kabuk-baslik-ad", 0, 130);
  expect(place()).toMatchObject({ width: 440 });
  measureBox("kabuk-baslik-sol", 0, 560);
  expect(place()).toMatchObject({ width: 414 });
  measureBox("kabuk-baslik-ad", 0, 180); // ekran değişti, adı daha uzun
  expect(place()).toMatchObject({ left: titleLeft(1366) + 180 + GAP, width: 364 });
});

it("tanıtım bandı kabuğu aşağı itince balon da iner", () => {
  open(1366, { band: 90 });
  measure(586);
  toast();
  expect(place()).toMatchObject({ top: 120 });
  toast(LONG); // çubuğa sığmayan ileti de bandın altında başlar
  measure(423);
  expect(place(LONG)).toMatchObject({ top: 120 + spacing.md, right: spacing.md });
});

it("alt sayfanın geri oku ve adı örtülmez", () => {
  open(1366, { child: <SubPageScreen /> });
  measure(586, 200, 36); // ad okun sağında başlar
  toast();
  expect(place()).toMatchObject({ left: titleLeft(1366) + 236 + GAP, width: 586 - 236 - GAP });
});

it("KRİTİK: iki satıra sığan ileti adın yanındaki boşlukta; sığmayanı adın sağından pencere kenarına yayılır, adı ve kenar çubuğunu örtmez", () => {
  open(1366);
  measure(423);
  toast();
  expect(place()).toMatchObject({ width: 423 - 130 - GAP });
  toast(LONG);
  const wide = place(LONG);
  expect(wide).toMatchObject({ left: titleLeft(1366) + 130 + GAP, right: spacing.md, top: 30 + spacing.md, alignItems: "center" });
  expect(wide).not.toHaveProperty("width");
});

it("ad bloğu dolduruyorsa (iki satırlık ad) kısa ileti de sağa yayılır", () => {
  open(800);
  measure(203, 203);
  toast();
  const st = place();
  expect(st).toMatchObject({ right: spacing.md });
  expect(st).not.toHaveProperty("width");
});

it("geniş ekranda uzun ileti de çubukta durur (balonun en geniş hâli sığar)", () => {
  open(1920);
  measure(1100);
  toast(LONG);
  expect(place(LONG)).toMatchObject({ width: 1100 - 130 - GAP });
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
