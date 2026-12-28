// Author: mertaygn, cglrgrkn
/**
 * SHP-12 a + SHP-14 l (Y551) · SHP-13 g (istem 136 G5-K) — KABUĞUN ACİL DURDUR YERLEŞİM KARARI.
 * Y551: masaüstü genişliğinde yüzen çubuk sol menünün ALTINA alınır — aynı yükseklik + renk, her ekranda ve kaydırırken hep görünür,
 * içeriği örtmez; dizüstü 1366×768'de menü + çubuk birlikte sığar ("Çıkış Yap" örtülmez). Telefon / tablet yeri ayrı: yan telefonda
 * (ray) çubuk menü simgelerini örtmez.
 * SÖZLEŞME:
 *  1. sidebar: GES'e `sol` = güvenli alan + boşluk, `genislik` = menü genişliği − 2 boşluk; GES'in bildirdiği yükseklik kadar yer menü
 *     listesinin ALTINDA ayrılır (`kabuk-acil-durdur-yeri`); çubuk görünmezken yer YOK.
 *  2. rail: `sol` = güvenli alan + ray genişliği + boşluk (menünün sağı), `genislik` YOK.
 *  3. bottom (telefon): eski yüzen yerleşim — `sol` / `genislik` YOK.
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
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
let mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => mockInsets,
}));

type GesProps = { sol?: number; genislik?: number; onYukseklik?: (h: number) => void; gizle?: boolean };
const mockGes: GesProps[] = [];
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: GesProps) => {
    mockGes.push(p);
    return null;
  },
}));

let mockKabuk: "bottom" | "rail" | "sidebar" = "sidebar";
let mockYukseklik = 800;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "sidebar" ? m.sahteMasaustu({ height: mockYukseklik }) : mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: 0,
    reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { rf, rs, spacing, touch } from "@/theme/tokens";

const setup = () =>
  render(
    <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>
  );
const son = () => mockGes[mockGes.length - 1];

beforeEach(() => {
  mockGes.length = 0;
  mockKabuk = "sidebar";
  mockYukseklik = 800;
  mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
});

describe("SHP-12 a — masaüstü: çubuk sol menünün altında", () => {
  it("KRİTİK: GES menü sütununa yerleşir (sol + menü genişliği)", () => {
    mockInsets = { top: 0, bottom: 0, left: 10, right: 0 };
    setup();
    expect(son().sol).toBe(10 + 12);
    expect(son().genislik).toBe(232 - 2 * 12); // düğme 208 px (onaylı tasarım s. 11)
  });

  it("KRİTİK (SHP-14 l): çubuğun yüksekliği kadar yer menü listesinin ALTINDA ayrılır — 'Çıkış Yap' örtülmez; görünmezken yer yok", () => {
    const u = setup();
    expect(u.queryByTestId("kabuk-acil-durdur-yeri")).toBeNull();
    act(() => son().onYukseklik?.(64));
    const yer = u.queryByTestId("kabuk-acil-durdur-yeri");
    expect(yer).not.toBeNull();
    expect((StyleSheet.flatten(yer!.props.style) as { height: number }).height).toBe(64);
    // yer kenar çubuğu sütununun SON çocuğu: kaydırılan menü listesi (Çıkış Yap dahil) onun ÜSTÜNDE biter
    const kenar = u.getByTestId("kabuk-kenar-cubugu");
    const cocuklar = kenar.children as { props: { testID?: string } }[];
    expect(cocuklar[cocuklar.length - 1].props.testID).toBe("kabuk-acil-durdur-yeri");
    expect(within(kenar).queryByLabelText("Çıkış Yap")).not.toBeNull();
    act(() => son().onYukseklik?.(0));
    expect(u.queryByTestId("kabuk-acil-durdur-yeri")).toBeNull();
  });
});

describe("SHP-13 g — ray: çubuk menünün sağından başlar", () => {
  it("KRİTİK: sol = güvenli alan + ray genişliği + boşluk; genişlik verilmez", () => {
    mockKabuk = "rail";
    mockInsets = { top: 0, bottom: 0, left: 30, right: 0 };
    setup();
    expect(son().sol).toBe(30 + 104 + spacing.md);
    expect(son().genislik).toBeUndefined();
  });
});

describe("telefon (alt menü): eski yüzen yerleşim", () => {
  it("sol / genişlik verilmez", () => {
    mockKabuk = "bottom";
    setup();
    expect(son().sol).toBeUndefined();
    expect(son().genislik).toBeUndefined();
  });
});

describe("SHP-14 l — dizüstü 1366 × 768: menü + çubuk BİRLİKTE sığar (kaydırmadan 'Çıkış Yap' görünür)", () => {
  // Onaylı tasarım (s. 8): "Çıkış Yap" kaydırılan listenin DIŞINDA, dipte sabit → ekran ne kadar alçak olursa olsun görünür.
  it("KRİTİK: 'Çıkış Yap' kaydırılan listede değil; listeden sonra, çubuğun yerinden önce", () => {
    mockYukseklik = 768;
    const u = setup();
    act(() => son().onYukseklik?.(64));
    expect(within(u.getByTestId("kabuk-menu-listesi")).queryByTestId("menu-cikis")).toBeNull();
    const cocuklar = u.getByTestId("kabuk-kenar-cubugu").children as { props: { testID?: string; label?: string } }[];
    expect(cocuklar[cocuklar.length - 2].props.testID).toBe("menu-cikis");
  });

  it("KRİTİK: 768 yükseklikte 'Daha Fazla' açıkken bile bütün rotalar + çıkış + çubuk kaydırmadan sığar", () => {
    mockYukseklik = 768;
    const u = setup();
    act(() => son().onYukseklik?.(64));
    act(() => void fireEvent.press(u.getByTestId("menu-daha-fazla")));
    const stil = (e: { props: { style?: unknown } }) => StyleSheet.flatten(e.props.style as object) as Record<string, number>;
    const kenar = stil(u.getByTestId("kabuk-kenar-cubugu"));
    const liste = StyleSheet.flatten(u.getByTestId("kabuk-menu-listesi").props.contentContainerStyle) as Record<string, number>;
    const satir = stil(u.getByTestId("menu-dashboard")).minHeight;
    const rotalar = within(u.getByTestId("kabuk-menu-listesi")).getAllByRole("button").length;
    expect(rotalar).toBe(10); // 6 + "Daha Fazla" + 3
    const cubuk = Math.max(touch.min, rs(52)) + rf(15) * 1.4;
    const marka = 64;
    expect(marka + 2 * liste.paddingVertical + rotalar * satir + (rotalar - 1) * liste.gap + satir + kenar.paddingBottom + cubuk).toBeLessThanOrEqual(768);
  });
});

// INC-A-7 (erken inceleme A-G5K-7 test + A-PLT-8, DÜŞÜK · SHP-12 a / SHP-14 l): çubuk `bottom = güvenli alan + boşluk`ta durur ama menü listesinin
// altında ayrılan yer YALNIZ çubuk yüksekliğiydi → alt güvenli alanı olan yerel tablette (3 tuşlu gezinme ≈ 48 px) çubuk listenin son öğesine
// ("Çıkış Yap") biniyordu. Yer = çubuk yüksekliği + alt güvenli alan.
describe("INC-A-7 — menü altında ayrılan yer alt güvenli alanı da sayar", () => {
  it("KRİTİK: güvenli alan 48 → yer = 64 + 48; güvenli alan 0 → 64 (web / masaüstü AYNEN)", () => {
    mockInsets = { top: 0, bottom: 48, left: 0, right: 0 };
    const u = setup();
    act(() => son().onYukseklik?.(64));
    expect((StyleSheet.flatten(u.getByTestId("kabuk-acil-durdur-yeri").props.style) as { height: number }).height).toBe(64 + 48);
    u.unmount();
    mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };
    const w = setup();
    act(() => son().onYukseklik?.(64));
    expect((StyleSheet.flatten(w.getByTestId("kabuk-acil-durdur-yeri").props.style) as { height: number }).height).toBe(64);
  });
});
