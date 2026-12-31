// Author: mertaygn, cglrgrkn
/** 2.4.5 #29 — telefonda büyük yazıda zilin sayısı ".." diye kesiliyordu: rozetin eni yazıya göre büyür, sayı üç noktayla kısalmaz.
 *  Boyu da: yazı 2.0'da sabit yükseklikli rozet sayının altını kesiyordu (telefonda ölçüldü: gereken 85, var olan 80 piksel). */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockUnread = 1;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], stm: "online", activeTreatment: { isActive: false } }, wsConnected: true, connectionQuality: "live", haveRealData: true,
    unreadCount: mockUnread, markAllRead: jest.fn(), clearNotifications: jest.fn(), reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

let windowSize: jest.SpyInstance;
afterEach(() => windowSize.mockRestore());

/** Rozetin eni, boyu ve yazısı; `fontScale` = telefonun yazı boyutu ayarı. */
function badge(unread: number, fontScale: number) {
  mockUnread = unread;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter
  windowSize = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 384, height: 824, scale: 1, fontScale });
  const u = render(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  const text = u.getByText(unread > 99 ? "99+" : String(unread));
  let box = text.parent;
  while (box && StyleSheet.flatten(box.props.style)?.position !== "absolute") box = box.parent;
  const style = StyleSheet.flatten(box?.props.style);
  const font = StyleSheet.flatten(text.props.style).fontSize * Math.min(fontScale, text.props.maxFontSizeMultiplier);
  const result = { room: style.minWidth - 2 * style.paddingHorizontal, needed: String(unread > 99 ? "99+" : unread).length * font * 0.6, lines: text.props.numberOfLines, fixedHeight: style.height ?? style.maxHeight };
  u.unmount();
  windowSize.mockRestore();
  return result;
}

it.each([[1, 1], [12, 1], [150, 1], [1, 1.5], [12, 1.5], [150, 1.5], [150, 2]])("KRİTİK: okunmamış %i, yazı boyutu %f → sayı rozete sığar, kesilmez", (unread, fontScale) => {
  const { room, needed, lines, fixedHeight } = badge(unread, fontScale);
  expect(room).toBeGreaterThanOrEqual(needed);
  expect(lines).toBeUndefined();
  expect(fixedHeight).toBeUndefined(); // yazının boyu telefonun yazı tipine bağlıdır, sayıyla tahmin edilmez
});
