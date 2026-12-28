// Author: mertaygn, cglrgrkn
/**
 * INC-A-67 (2) — GEÇ GELEN VERİ: abonelik ve canlı durum yanıtı profil ekranı AÇIKKEN gelir. Belirip kaybolan satır kartların üstünde durunca
 * altındaki her şey kayıyordu: o anda basılan kart / [Gösterim kipi] ıskalanıyordu. Kural: geç gelen her bilgi (süren seans, "İnternet yok")
 * kartların ALTINDA çizilir → kartlara kadar olan bölüm yanıttan önce ve sonra BİREBİR aynıdır.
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
const mockIdle = { snapshot: { coils: [], stm: "online", activeTreatment: { isActive: false } }, donanimBelirsiz: false };
let mockLive: Record<string, unknown> = mockIdle;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }) }));
let mockHak: Record<string, unknown> = {};
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => mockHak }));

import React from "react";
import { render } from "@testing-library/react-native";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const PLACEHOLDER = { tier: "baslangic", trialing: true, trialDaysLeft: 14, realtime: false, research: false, dogrulanamadi: false, dogrulamaNedeni: null };
type U = ReturnType<typeof render>;
type Node = ReturnType<U["getByTestId"]>;
const nodes = (u: U): Node[] => u.UNSAFE_root.findAll((n: Node) => typeof n.type === "string");
const LAST_CARD = "Araştırma Modu profili";
/** Son karta (o da dâhil) kadar çizilen her şey: tür, yazı, stil. */
function upToCards(u: U): string {
  const all = nodes(u);
  const last = all.findIndex((n) => n.props.accessibilityLabel === LAST_CARD);
  expect(last).toBeGreaterThan(0);
  return JSON.stringify(all.slice(0, last + 1).map((n) => [n.type, n.props.style, typeof n.props.children === "string" ? n.props.children : null]));
}
const indexOf = (u: U, testID: string) => nodes(u).findIndex((n) => n.props.testID === testID);

beforeEach(() => {
  mockLive = mockIdle;
  mockHak = PLACEHOLDER;
});

it.each([
  ["internet yok", () => { mockHak = { ...PLACEHOLDER, dogrulanamadi: true, dogrulamaNedeni: "ag" }; }, "karsilama-internet-yok"],
  ["seans sürüyor", () => {
    mockLive = { ...mockIdle, wsConnected: true, haveRealData: true, telemetryStale: false, snapshot: { coils: [], stm: "online", activeTreatment: { isActive: true, durationSec: 1200 }, patient: { name: "Boncuk" } } };
  }, "karsilama-seans-suruyor"],
])("KRİTİK SIRA: ekran açıkken '%s' bilgisi gelince satır kartların ALTINDA belirir, kartlar kaymaz", (_ad, late, line) => {
  const u = render(<WelcomeScreen />);
  const before = upToCards(u);
  expect(indexOf(u, line)).toBe(-1);
  late();
  u.rerender(<WelcomeScreen />);
  expect(upToCards(u)).toBe(before);
  expect(indexOf(u, line)).toBeGreaterThan(nodes(u).findIndex((n) => n.props.accessibilityLabel === LAST_CARD));
});

it.each(["yetki", "cevrimdisiOturum"])("abonelik yanıtı '%s' ile dönünce hiçbir şey belirmez, hiçbir şey kaymaz", (neden) => {
  const u = render(<WelcomeScreen />);
  const before = nodes(u).length;
  mockHak = { ...PLACEHOLDER, dogrulanamadi: true, dogrulamaNedeni: neden };
  u.rerender(<WelcomeScreen />);
  expect(nodes(u).length).toBe(before);
});
