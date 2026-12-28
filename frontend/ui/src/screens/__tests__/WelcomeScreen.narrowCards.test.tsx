// Author: mertaygn, cglrgrkn
/**
 * Profile cards on a narrow phone. The cards share one wrapper style whose `flexBasis: 280` decides wrapping on wide screens. When they are stacked
 * the same number is a HEIGHT: a card with longer text (320 px wide phone) shrank to 280 and its bottom went under the next card.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopMandalBandi", () => ({ EstopMandalBandi: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockSize: "sahteTelefon" | "sahteRay" | "sahteMasaustu" = "sahteTelefon";
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock")[mockSize](),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
jest.mock("@/context/EntitlementContext", () => ({
  useEntitlement: () => ({ tier: "baslangic", trialing: false, trialDaysLeft: 0, realtime: false, research: true, dogrulanamadi: false, dogrulamaNedeni: null }),
}));

import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { render } from "@testing-library/react-native";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

type Node = { props: { style?: unknown }; parent: Node | null };
/** Style of the nearest ancestor that sets `flexBasis` — the card's wrapper. */
function wrapperOf(node: Node): ViewStyle {
  for (let n: Node | null = node; n; n = n.parent) {
    const s = StyleSheet.flatten(n.props.style as ViewStyle) ?? {};
    if (s.flexBasis !== undefined) return s;
  }
  throw new Error("wrapper not found");
}
const NAMES = ["Evcil Hayvan Sahibi", "Veteriner Hekim", "Araştırma Modu"];

it.each(NAMES)("telefonda alt alta: '%s' kartı içeriği kadar uzar, kısılıp sonrakinin altında kalmaz", (name) => {
  mockSize = "sahteTelefon";
  const s = wrapperOf(render(<WelcomeScreen />).getByText(name) as unknown as Node);
  expect(s).toMatchObject({ flexBasis: "auto", flexShrink: 0, flexGrow: 0 });
});

it.each(NAMES)("bilgisayarda yan yana: '%s' kartının sarma genişliği durur", (name) => {
  mockSize = "sahteMasaustu";
  const s = wrapperOf(render(<WelcomeScreen />).getByText(name) as unknown as Node);
  expect(s.flexShrink).toBe(1);
  expect(typeof s.flexBasis).toBe("number");
});

it("tablette iki kart yan yana: genişliğin yarısı", () => {
  mockSize = "sahteRay";
  const s = wrapperOf(render(<WelcomeScreen />).getByText(NAMES[0]) as unknown as Node);
  expect(s).toMatchObject({ flexBasis: "47%", flexShrink: 1 });
});
