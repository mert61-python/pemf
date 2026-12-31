// Author: mertaygn, cglrgrkn
/**
 * Profile cards on a narrow phone. Side by side the cards share the row (`flex: 1`). When they are stacked the same rule is a HEIGHT:
 * a card with longer text (320 px wide phone) shrank and its bottom went under the next card.
 */
jest.mock("@/services/apiClient", () => ({ platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopLatchBand", () => ({ EstopLatchBand: () => null }));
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

const cardOf = (u: ReturnType<typeof render>, name: string) => StyleSheet.flatten(u.getByLabelText(`${name} profili`).props.style) as ViewStyle;
const NAMES = ["Evcil Hayvan Sahibi", "Veteriner Hekim", "Araştırma Modu"];

it.each([["telefonda", "sahteTelefon"], ["tablette", "sahteRay"]] as const)("%s alt alta: kart içeriği kadar uzar, kısılıp sonrakinin altında kalmaz", (_where, size) => {
  mockSize = size;
  const u = render(<WelcomeScreen />);
  // Kural ötekilerle ezilmez, hiç yazılmaz: telefonda `flex: 1` + `flexBasis: "auto"` tabanı yine 0 yapar (tarayıcıda yapmaz).
  for (const name of NAMES) {
    const card = cardOf(u, name);
    expect([card.flex, card.flexGrow, card.flexShrink, card.flexBasis, card.height, card.flexDirection]).toEqual([undefined, undefined, undefined, undefined, undefined, "row"]);
  }
  expect(u.getByText("Seansı başlatın ve izleyin.")).toBeTruthy(); // dar kartta kısa cümle
});

it("bilgisayarda yan yana: üç kart eşit genişlikte ve eşit boyda", () => {
  mockSize = "sahteMasaustu";
  const u = render(<WelcomeScreen />);
  const cards = NAMES.map((name) => cardOf(u, name));
  for (const c of cards) expect(c).toMatchObject({ flex: 1, minWidth: 0, minHeight: cards[0].minHeight });
  expect(cards[0].minHeight).toBeGreaterThanOrEqual(220);
});

it("bilgisayarda açıklaması uzun kartın adı ötekilerle aynı hizada başlar; 'Aç' kartın dibinde", () => {
  mockSize = "sahteMasaustu";
  const u = render(<WelcomeScreen />);
  const flat = (style: unknown) => StyleSheet.flatten(style as ViewStyle);
  for (const name of NAMES) {
    let words = u.getByText(name).parent;
    while (words && flat(words.props.style)?.flexGrow !== 1) words = words.parent;
    expect(flat(words?.props.style).justifyContent).toBeUndefined();
  }
  for (const open of u.getAllByText("Aç")) expect(flat(open.parent?.parent?.props.style).marginTop).toBe("auto");
});
