// Author: mertaygn, cglrgrkn
/**
 * DA-43 (INC-E-40 (3)) + BG72 — İngilizce "Experiment" telefonda sözcük ortasından bölünmez, sol menüde "Experiment (AI …" diye kesilmez.
 * SÖZLEŞME (yerleşim jsdom'da ölçülmez; ölçü `DENETIM/ZINCIR/d24/DA2` tarayıcı kanıtı): alt menü yuvası adının eni kadar yer alır (eşit bölme
 * yok), dokunma tabanı korunur; kenar çubuğunda ad iki satıra iner ve çubuğa sığmak için daralabilir.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null),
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
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "researcher", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";

const ciz = () => render(<AppShell activeRoute="dashboard" title="T" subtitle="S" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
beforeEach(async () => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage("en");
});
afterEach(async () => {
  await i18n.changeLanguage("tr");
  __bayrakTestiAyarla(null);
});

it("KRİTİK (telefon): alt menü yuvaları eşit bölünmez — her yuva adının eninden başlar; dokunma hedefi ≥ 44", () => {
  mockDar = true;
  const u = ciz();
  expect(u.queryAllByText("Experiment")).toHaveLength(1);
  const yuvalar = within(u.getByTestId("kabuk-alt-menu")).getAllByRole("button");
  expect(yuvalar.length).toBeGreaterThanOrEqual(4);
  for (const y of yuvalar) {
    const s = StyleSheet.flatten(y.props.style) as Record<string, unknown>;
    expect([y.props.testID, s.flex, s.flexBasis, s.flexGrow, s.flexShrink]).toEqual([y.props.testID, undefined, "auto", 1, 1]);
    expect(s.minWidth).toBeGreaterThanOrEqual(44);
  }
});

it("KRİTİK (BG72, bilgisayar): kenar çubuğunda ad tam — sığmazsa ikinci satıra iner, kesilmez", () => {
  mockDar = false;
  const u = ciz();
  const ad = u.getByText("Experiment (AI Pro)");
  expect(ad.props.numberOfLines).toBe(2);
  expect((StyleSheet.flatten(ad.props.style) as { flexShrink?: number }).flexShrink).toBe(1);
});
