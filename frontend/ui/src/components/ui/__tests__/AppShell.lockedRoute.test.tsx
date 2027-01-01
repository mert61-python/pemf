// Author: mertaygn, cglrgrkn
/**
 * Kapalı modülün menü satırı gizlenmez: gri + kilit durur, basınca ekran açılmaz, nedeni söylenir (2.4.5 · Y839). Öteki satırlar ve ACİL DURDUR
 * etkilenmez. GERÇEK: AppShell, katalog. SAHTE: ağ, bağlamlar.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { GlobalEmergencyStop: () => <T>ACİL DURDUR</T> };
});
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockShell: "bottom" | "rail" | "sidebar" = "sidebar";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockShell === "sidebar" ? m.sahteMasaustu() : mockShell === "rail" ? m.sahteRay() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { give, Rights } from "@/context/__tests__/accessRig";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";

const go = jest.fn();
const toast = jest.fn();
beforeEach(() => { jest.clearAllMocks(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));

it.each(["sidebar", "rail", "bottom"] as const)("%s: simülasyon satırı sonradan kilitlenir, basınca açılmaz; öteki satırlar ve ACİL DURDUR yerinde", (shell) => {
  mockShell = shell;
  const u = render(<Rights><AppShell activeRoute="dashboard" onRouteChange={go}><Text>içerik</Text></AppShell></Rights>);
  fireEvent.press(u.getByTestId("menu-daha-fazla"));
  const label = u.getByTestId("menu-simulator").props.accessibilityLabel as string;
  give({ locks: { simulasyon: lockOf("module_not_licensed", "clinic_not_licensed") } });
  expect(u.getByTestId("menu-simulator").props.accessibilityLabel).toBe(`${label}, kilitli`);
  fireEvent.press(u.getByTestId("menu-simulator"));
  expect(go).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith("Simülasyon kliniğinizde yok. Klinik yöneticinizle görüşün.", "info");
  expect(u.getAllByText("ACİL DURDUR").length).toBeGreaterThan(0);
  expect(u.getByTestId("menu-kpi").props.accessibilityLabel).not.toMatch(/kilitli/);
  give(null);
  fireEvent.press(u.getByTestId("menu-simulator"));
  expect(go).toHaveBeenCalledWith("simulator");
});
