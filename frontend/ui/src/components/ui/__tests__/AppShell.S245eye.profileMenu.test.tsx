// Author: mertaygn, cglrgrkn
/**
 * Göz R1-31 / R1-32 — telefonda profil menüsü: aynı e-posta iki satırda yazıyordu; «… Değiştir (bu cihaz)» penceresi menünün İÇİNDE
 * açıldığından altta menünün başlığı ve X'i kalıyordu. GERÇEK: AppShell, MenuPopup, OperatorSwitcher. Sahte: bağlamlar, pencere boyu.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon() }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
let mockMode = "researcher";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "deneme@example.invalid" } }) }));
const mockOp = {
  operators: [], active: null, multiUser: false, kimlikDbOkunamiyor: false,
  lock: jest.fn(), refresh: jest.fn(async () => {}), switchTo: jest.fn(), enroll: jest.fn(),
};
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp, AUTO_LOCK_MS: 600000 }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { markWindowPress, TAP_GUARD_MS } from "@/hooks/useTapGuard";

beforeEach(() => { jest.useFakeTimers(); mockMode = "researcher"; });
afterEach(() => { jest.useRealTimers(); });
const open = async () => {
  const u = render(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  await act(async () => { fireEvent.press(u.getByLabelText("Profil değiştir")); });
  return u;
};
/** Ekranda mı? Öğenin kendisi karşılaştırılmaz: düşen sınama bütün ağacı yazmaya çalışıp takılıyordu. */
const shown = (q: { queryByTestId: (id: string) => unknown }, ...ids: string[]) => ids.map((id) => q.queryByTestId(id) !== null);
/** Menü çift basış koruması için yarım saniye daha yerinde kalır. */
const settle = () => act(async () => { jest.advanceTimersByTime(TAP_GUARD_MS * 2); });

it.each([["researcher", "Araştırmacı Değiştir (bu cihaz)"], ["veterinarian", "Hekim Değiştir (bu cihaz)"]])(
  "KRİTİK (%s): e-posta tek satırda; öteki satır açtığı pencerenin adını söyler", async (mode, name) => {
    mockMode = mode;
    const menu = within((await open()).getByTestId("profil-menu-kart"));
    expect(menu.queryAllByText(/deneme@example\.invalid/)).toHaveLength(1);
    expect(menu.getByTestId("operator-cipi")).toHaveTextContent(name);
    expect(menu.getByLabelText(name)).toBeTruthy();
  });

it("KRİTİK: satıra basınca pencere açılır, menü kapanır; pencere menü kapandıktan sonra da durur ve kendi Kapat'ıyla kapanır", async () => {
  const u = await open();
  await act(async () => { fireEvent.press(u.getByTestId("operator-cipi")); });
  await settle();
  expect(shown(u, "profil-menu-kart")).toEqual([false]);
  const card = within(u.getByTestId("operator-penceresi"));
  expect(card.getByText("Araştırmacı Değiştir (bu cihaz)")).toBeTruthy();
  await act(async () => { fireEvent.press(card.getByText("Kapat")); });
  await settle();
  expect(shown(u, "operator-penceresi")).toEqual([false]);
});

/** Menünün çizildiği katmanın saydamlığı; hiçbir katman saydam değilse null. */
const menuOpacity = (u: Awaited<ReturnType<typeof open>>) => {
  let n = u.queryByTestId("profil-menu-kart");
  while (n && StyleSheet.flatten(n.props.style as never as object as { opacity?: number })?.opacity === undefined) n = n.parent;
  return n ? (StyleSheet.flatten(n.props.style as never as object) as { opacity?: number }).opacity : null;
};

it("KARŞIT: üstüne pencere açılmadan kapanan menü soluk ama görünür bekler (kaybolup boş kalmaz)", async () => {
  const u = await open();
  await act(async () => { markWindowPress(); fireEvent.press(within(u.getByTestId("profil-menu-kart")).getByLabelText("Kapat")); });
  expect([shown(u, "profil-menu-kart"), menuOpacity(u)]).toEqual([[true], 0.6]);
  await settle();
  expect(shown(u, "profil-menu-kart")).toEqual([false]);
});

it.each([["operator-cipi", "operator-penceresi"], ["profil-menu-hesaplar", "hesap-menusu"]])("KRİTİK: menüden pencere (%s) açılır açılmaz menü görünmez; iki başlık ve iki X birlikte okunmaz", async (row, opened) => {
  const u = await open();
  const opacity = () => menuOpacity(u);
  expect(opacity()).toBeNull();
  await act(async () => { markWindowPress(); fireEvent.press(u.getByTestId(row)); }); // gerçek basış pencereyi yarım saniye tutar
  expect([shown(u, opened, "profil-menu-kart"), opacity()]).toEqual([[true, true], 0]); // koruma sürer, menü görünmez
  await settle();
  expect(shown(u, opened, "profil-menu-kart")).toEqual([true, false]);
});

it("pencereden e-posta hesaplarına geçilir: biri kapanır, öteki açılır", async () => {
  const u = await open();
  await act(async () => { fireEvent.press(u.getByTestId("operator-cipi")); });
  await settle();
  await act(async () => { fireEvent.press(within(u.getByTestId("operator-penceresi")).getByLabelText("E-posta hesapları")); });
  await settle();
  expect(shown(u, "operator-penceresi", "hesap-menusu")).toEqual([false, true]);
});

it("hayvan sahibinde ikinci satır yok: o pencere de yalnız hesabı gösterirdi; hesap yolu «E-posta hesapları» satırında kalır", async () => {
  mockMode = "pet_owner";
  const menu = within((await open()).getByTestId("profil-menu-kart"));
  expect(shown(menu, "operator-cipi", "profil-menu-hesaplar")).toEqual([false, true]);
});
