// Author: mertaygn, cglrgrkn
/**
 * UX-023 YERLEŞİMİ (Y562 karar 10 + Y551, istem 136 G5-K) — "Seans kartındaki iki ACİL DURDUR kalır, metin aynı; yapışkan çubuk kart
 * görünürken gizlenmez." Metin (kritik) D şeridinde; burada GİZLEME MANTIĞI.
 * ÖNCE: ekran kendi durdurma düğmesini çizince (Kontrol / Ana Ekran — `KendiDurdurmaIsareti`) ortak çubuk HER kabuk türünde gizleniyordu
 * (A-51: yüzen çubuk içeriğin üstünde fazlalıktı). Y551'den beri masaüstünde çubuk sol menünün ALTINDA, içeriği örtmez → "her ekranda,
 * kaydırırken hep görünür": seans kartı ekrandayken de kalkmaz.
 * SÖZLEŞME: tam kenar çubuğunda `gizle` HİÇ verilmez (false); telefon (alt menü) ve rayda yüzen çubuk A-51 / UX-098 ile AYNEN gizlenir.
 * Kart + yapışkan "TÜM BOBİNLERİ" ikilisi: ControlScreen.UX023.ikiAcilDurdur.test.tsx.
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
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockGes: { gizle?: boolean }[] = [];
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({
  GlobalEmergencyStop: (p: { gizle?: boolean }) => {
    mockGes.push(p);
    return null;
  },
}));
let mockKabuk: "bottom" | "rail" | "sidebar" = "sidebar";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "sidebar" ? m.sahteMasaustu() : mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: true } },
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
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { KendiDurdurmaIsareti } from "@/components/ui/KendiDurdurmaKontrolu";

/** Ekran kendi ACİL DURDUR'unu (seans kartı / yapışkan düğme) çiziyor: işaret takılı. */
async function kendiDugmesiOlanEkran() {
  render(
    <AppShell activeRoute="control" title="T" subtitle="S" onRouteChange={jest.fn()}>
      <Text>seans kartı</Text>
      <KendiDurdurmaIsareti />
    </AppShell>
  );
  await act(async () => {});
  return mockGes[mockGes.length - 1];
}

beforeEach(() => {
  mockGes.length = 0;
  mockKabuk = "sidebar";
});

describe("UX-023 karar 10 — ortak çubuk kart görünürken gizlenmez", () => {
  it("KRİTİK: masaüstü (çubuk menünün altında): ekran kendi düğmesini çizerken de çubuk GİZLENMEZ", async () => {
    expect((await kendiDugmesiOlanEkran()).gizle).toBe(false);
  });

  it("telefon (yüzen çubuk içeriğin üstünde): A-51 aynen — ekranın kendi düğmesi varken gizlenir", async () => {
    mockKabuk = "bottom";
    expect((await kendiDugmesiOlanEkran()).gizle).toBe(true);
  });

  it("ray (yüzen çubuk): A-51 aynen — gizlenir", async () => {
    mockKabuk = "rail";
    expect((await kendiDugmesiOlanEkran()).gizle).toBe(true);
  });
});
