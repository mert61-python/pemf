// Author: mertaygn, cglrgrkn
/**
 * UX-108 (istem 134 UX2, istem 136 G5-K) — "Yan çevrilince (824×384) bilgisayar düzenine geçiyor: yazısız 7 simgelik sütun."
 * Ray (yan telefon / tablet dikey / dar PC penceresi) menüsü yalnız simgeydi; kullanıcı hangi simgenin ne olduğunu bilmiyordu.
 * KARAR (LISTE §2 UX-108 önerisi): rayda SİMGE + KISA AD. Görünen ad alt menünün kısa adı (varsa), sesli okuma TAM ad; ad iki satıra iner,
 * yazı 11 px tabanının altına inmez. SHP-13 g ile birlikte (çubuk rayın sağında: AppShell.SHP12a…).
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
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteRay({ width: 824, height: 384, isShort: true, isLandscapePhone: true }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: "live",
    unreadCount: 0,
    reconnect: jest.fn(),
  }),
}));
let mockMod: "veterinarian" | "researcher" = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { StyleSheet, Text } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const setup = () =>
  render(
    <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>
  );

beforeEach(() => {
  mockMod = "veterinarian";
});

describe("UX-108 — rayda simge + kısa ad", () => {
  it("KRİTİK: ray menüsünde adlar GÖRÜNÜR (yazısız simge sütunu değil) — UX-072 'Daha fazla' grubu açılınca seyrekler de", () => {
    const u = setup();
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    const ray = within(u.getByTestId("kabuk-kenar-cubugu"));
    for (const ad of ["Ana Ekran", "Seans", "Hastalar", "Yapay zekâ", "Geçmiş", "Ayarlar", "Daha Fazla", "Sensörler", "Raporlar", "Simülasyon", "Çıkış Yap"]) {
      expect(ray.queryByText(ad)).not.toBeNull();
    }
    // B4 (G5b-1a): AI Geçmişi artık Geçmiş'in sekmesi — rayda ikinci bir geçmiş öğesi YOK
    expect(ray.queryByText("AI Geçmişi")).toBeNull();
  });

  it("KRİTİK: rayda KISA ad görünür, sesli okuma TAM adı alır (araştırmanın 'Deney (AI Pro)'su → 'Deney')", () => {
    mockMod = "researcher";
    const u = setup();
    const ray = within(u.getByTestId("kabuk-kenar-cubugu"));
    expect(ray.queryByText("Deney")).not.toBeNull();
    expect(ray.queryByText("Deney (AI Pro)")).toBeNull();
    expect(ray.queryByLabelText("Deney (AI Pro)")).not.toBeNull();
    fireEvent.press(u.getByTestId("menu-daha-fazla")); // alçak rayda (yan telefon) "Daha Fazla" grubunda
    expect(ray.queryByText("Analizler")).not.toBeNull();
  });

  it("ad iki satıra iner (kesilmez), 11 px tabanının altına inmez", () => {
    const u = setup();
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    const metin = within(u.getByTestId("kabuk-kenar-cubugu")).getByText("Simülasyon");
    expect(metin.props.numberOfLines).toBe(2);
    const stil = StyleSheet.flatten(metin.props.style) as { fontSize: number; textAlign?: string };
    expect(stil.fontSize).toBeGreaterThanOrEqual(11);
    expect(stil.textAlign).toBe("center");
  });
});
