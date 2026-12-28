// Author: mertaygn, cglrgrkn
/**
 * SHP-13 e + SHP-20 (alt menü) — "Daha Fa…" (5 yuvalı alt menüde 60 / 64 px, büyük yazıda daha çok ad) → ad iki satıra iner, kesilmez.
 * SÖZLEŞME: alt menü adları ortalı, en çok iki satır, 11 px tabanı korunur.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockDar = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockDar ? m.sahteTelefon({ width: 360, contentWidth: 312 }) : m.sahteMasaustu({ width: 1366, height: 768 });
  },
}));
let mockOkunmamis = 0;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: mockOkunmamis,
    reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ logout: jest.fn(), session: { email: "aygun.ornek@klinik-ornek.com" } }),
}));
type Op = { active: { id: string; display_name: string } | null; multiUser: boolean; kimlikDbOkunamiyor: boolean };
let mockOp: Op = { active: null, multiUser: false, kimlikDbOkunamiyor: false };
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({
    operators: [], lock: jest.fn(), refresh: jest.fn(async () => {}), switchTo: jest.fn(), enroll: jest.fn(), ...mockOp,
  }),
  AUTO_LOCK_MS: 600000,
}));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const ciz = () =>
  render(
    <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>,
  );

beforeEach(() => {
  mockOkunmamis = 0;
  mockDar = true;
  mockOp = { active: null, multiUser: false, kimlikDbOkunamiyor: false };
});

describe("SHP-13 e + SHP-20 — alt menü adı kesilmez", () => {
  it("KRİTİK: 'Daha Fazla' iki satıra iner (ortalı), 11 px tabanı korunur", () => {
    const u = ciz();
    const ad = u.getByText("Daha Fazla");
    expect(ad.props.numberOfLines).toBe(2);
    const st = StyleSheet.flatten(ad.props.style) as { fontSize: number; textAlign?: string };
    expect(st.textAlign).toBe("center");
    expect(st.fontSize).toBeGreaterThanOrEqual(11);
  });

  it("KRİTİK: rota adları da ('Ana Ekran') iki satıra iner", () => {
    const u = ciz();
    expect(within(u.getByTestId("menu-dashboard")).getByText("Ana Ekran").props.numberOfLines).toBe(2);
  });
});
