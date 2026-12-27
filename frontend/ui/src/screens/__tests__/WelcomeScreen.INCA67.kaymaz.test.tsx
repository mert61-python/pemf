// Author: mertaygn, cglrgrkn
/**
 * INC-A-67 (2) — GEÇ GELEN VERİ: profil ekranı açılınca plan rozeti çizilir, abonelik yanıtı gelince kaybolur (ya da internet yok rozetine döner).
 * Araştırma kartındaki "eklenti gerektirir" notu da aynı anda kalkar. Yerleri ayrılmadığı için altlarındaki her şey ~34 px kayıyordu: o anda
 * basılan [Gösterim kipi] (48 px) ıskalanıyor, gösterim başlamıyordu. Kural: ikisinin de yeri hep durur → kartlar ve düğme kaymaz.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "govde",
}));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopMandalBandi", () => ({ EstopMandalBandi: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
let mockHak: Record<string, unknown> = {};
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => mockHak }));

import React from "react";
import { StyleSheet, type TextStyle, type ViewStyle } from "react-native";
import { render } from "@testing-library/react-native";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const YER_TUTUCU = { tier: "baslangic", trialing: true, trialDaysLeft: 14, realtime: false, research: false, dogrulanamadi: false, dogrulamaNedeni: null };
type U = ReturnType<typeof render>;
const satir = (u: U) => StyleSheet.flatten(u.getByTestId("karsilama-plan-satiri").props.style) as ViewStyle;
/** Rozetin yüksekliği (tek satır): iç boşluk + kenarlık + yazı satırı. */
function rozetYuksekligi(u: U, yazi: RegExp): number {
  const r = StyleSheet.flatten(u.getByTestId("karsilama-plan-rozeti").props.style) as ViewStyle;
  const y = StyleSheet.flatten(u.getByText(yazi).props.style) as TextStyle;
  return 2 * (r.paddingVertical as number) + 2 * (r.borderWidth as number) + (y.lineHeight as number);
}

it.each(["yetki", "cevrimdisiOturum"])("KRİTİK: abonelik yanıtı geç gelip rozeti kaldırınca (neden '%s') satır rozetin yerini tutar", (neden) => {
  mockHak = YER_TUTUCU;
  const u = render(<WelcomeScreen />);
  const h = rozetYuksekligi(u, /14/);
  expect(satir(u).minHeight).toBe(h);
  mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: neden };
  u.rerender(<WelcomeScreen />);
  expect(u.queryByTestId("karsilama-plan-rozeti")).toBeNull();
  expect(satir(u).minHeight).toBe(h);
});

it.each([
  ["abonelik doğrulanamadı", { dogrulanamadi: true, dogrulamaNedeni: "yetki" }],
  ["araştırma eklentisi varmış", { research: true }],
])("KRİTİK: araştırma kartının \"eklenti gerektirir\" notu geç gelen yanıtla kalkınca (%s) kart kısalmaz — yeri durur", (_ad, sonuc) => {
  mockHak = YER_TUTUCU;
  const u = render(<WelcomeScreen />);
  const yer = () => StyleSheet.flatten(u.getByTestId("karsilama-arastirma-notu-yeri").props.style) as ViewStyle;
  const yazi = u.getByText("Araştırma eklentisi gerektirir");
  const not = StyleSheet.flatten(u.getByTestId("karsilama-arastirma-notu").props.style) as ViewStyle;
  const h = 2 * (not.paddingVertical as number) + 2 * (not.borderWidth as number) + ((StyleSheet.flatten(yazi.props.style) as TextStyle).lineHeight as number);
  expect(yer().minHeight).toBe(h);
  mockHak = { ...YER_TUTUCU, ...sonuc };
  u.rerender(<WelcomeScreen />);
  expect(u.queryByText("Araştırma eklentisi gerektirir")).toBeNull();
  expect(yer().minHeight).toBe(h);
});

it("internet yok rozeti ve gerçek zamanlı rozeti aynı yükseklikte — biri ötekine dönünce de kaymaz", () => {
  mockHak = { ...YER_TUTUCU, realtime: true };
  const u = render(<WelcomeScreen />);
  const gz = StyleSheet.flatten(u.getByText("Analizler sıra beklemeden yapılır").props.style) as TextStyle;
  const h = rozetYuksekligi(u, /14/);
  expect(gz.lineHeight).toBe((StyleSheet.flatten(u.getByText(/14/).props.style) as TextStyle).lineHeight);
  mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: "ag" };
  u.rerender(<WelcomeScreen />);
  expect(rozetYuksekligi(u, /İnternet yok/)).toBe(h);
});
