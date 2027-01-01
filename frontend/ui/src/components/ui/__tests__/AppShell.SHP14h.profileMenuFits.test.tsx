// Author: mertaygn, cglrgrkn
/**
 * SHP-14 h (sahip 21-12 telefon turu, 360 px) — profil menüsünün sol kenarı ekran DIŞINDA: uzun e-posta ("E-posta hesapları · …") kartı
 * içeriği kadar genişletiyordu (yalnız minWidth vardı), simgeler + başlık kesiliyordu.
 * SÖZLEŞME: kart genişliği ekran − 2 kenar boşluğunu AŞMAZ; e-posta satırı tek satır "…" ile kısalır (kart değil metin kısalır).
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
import { spacing } from "@/theme/tokens";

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

describe("SHP-14 h — profil menüsü ekran dışına taşmaz", () => {
  it("KRİTİK: kart genişliği ekran − 2 kenar boşluğunu aşmaz (uzun e-posta kartı genişletmez)", () => {
    const u = ciz();
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    const kart = StyleSheet.flatten(u.getByTestId("profil-menu-kart").props.style) as { maxWidth?: number; minWidth?: number };
    expect(kart.maxWidth).toBeLessThanOrEqual(360); // telefonda ekranın eninde yaprak
    expect(Number(kart.minWidth)).toBeLessThanOrEqual(Number(kart.maxWidth));
  });
  it("menüdeki hesap satırı uzun e-postayı KESMEZ, alt satıra indirir (başlıktaki çip tek satır kalır: TE-14 g)", () => {
    const u = ciz();
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    // Göz R1-31: e-posta yalnız «E-posta hesapları» satırında; hekim satırı açtığı pencerenin adını söyler.
    expect(within(u.getByTestId("profil-menu-hesaplar")).getByText(/aygun\.ornek@klinik-ornek\.com/).props.numberOfLines).toBeUndefined();
    expect(within(u.getByTestId("operator-cipi")).getByText("Hekim Değiştir (bu cihaz)").props.numberOfLines).toBeUndefined();
  });
});
