// Author: mertaygn, cglrgrkn
/**
 * UX-078 (Y562 karar 8 · LISTE-243-TAMAM) — "Teşhis" tıbbi iddiası menüden kalkar.
 * Uyarı metni "ön değerlendirmedir, kesin tanı değildir" derken menü / başlık "Akıllı Teşhis" diyordu.
 * KARAR: sayfa başlığı "Yapay zekâ ile ön değerlendirme" · menü "Yapay zekâ" · ev sahibinde menü "Kedim" (TR + EN).
 * Bu dosya KABUK kısmını kilitler (shell.json + AppShell menü adı); düğme "Değerlendir" ve ai.json metinleri başka şeridin kolu.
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
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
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
let mockKabuk: "bottom" | "sidebar" = "sidebar";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "sidebar" ? m.sahteMasaustu() : m.sahteTelefon();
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
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";

import { AppShell } from "@/components/ui/AppShell";
import type { RouteKey } from "@/types/domain";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
const setup = () =>
  render(
    <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>
  );

beforeEach(() => {
  mockKabuk = "sidebar";
  mockMod = "veterinarian";
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

describe("UX-078 — menü ve sayfa başlığı 'Teşhis' demez", () => {
  it("veteriner kenar çubuğu: 'Yapay zekâ' (görünen + ekran okuyucu), 'Akıllı Teşhis' / 'Teşhis' YOK", () => {
    const u = setup();
    expect(u.queryByText("Yapay zekâ")).not.toBeNull();
    expect(u.queryByLabelText("Yapay zekâ")).not.toBeNull();
    expect(u.queryByLabelText("Akıllı Teşhis")).toBeNull();
    expect(u.queryByText(/Teşhis/)).toBeNull();
  });

  it("telefon: 'Daha Fazla' çekmecesinde görünen ad da 'Yapay zekâ' (kısa 'Teşhis' kalktı; UX-111 alt menüsünde değil)", () => {
    mockKabuk = "bottom";
    const u = setup();
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(u.queryByText("Yapay zekâ")).not.toBeNull();
    expect(u.queryByText(/Teşhis/)).toBeNull();
  });

  it("ev sahibi: menü 'Kedim'", () => {
    mockMod = "pet_owner";
    const u = setup();
    expect(u.queryByLabelText("Kedim")).not.toBeNull();
    expect(u.queryByLabelText("Yapay zekâ")).toBeNull();
  });

  // Onaylı tasarım (s. 8): başlık = menüdeki ad, alt başlık yok. SG.G1 / G2, karar #12: araştırmada klinik dili, ev sahibinde "Hasta" yok.
  it.each([
    ["veterinarian", ["Ana Ekran", "Seans", "Hastalar", "Yapay zekâ", "Geçmiş", "Ayarlar", "Sensörler", "Raporlar", "Simülasyon"]],
    ["researcher", ["Ana Ekran", "Deney (AI Pro)", "Örnekler", "Analizler", "Geçmiş", "Ayarlar", "Sensörler", "Raporlar", "Simülasyon"]],
    ["pet_owner", ["Ana Ekran", "Seans", "Hayvanlarım", "Kedim", "Geçmiş", "Ayarlar", "Sensörler", "Raporlar", "Simülasyon"]],
  ])("KRİTİK: %s — üst çubukta menüdeki ad", (kip, adlar) => {
    mockMod = kip;
    const rotalar: RouteKey[] = ["dashboard", "control", "patients", "ai", "gecmis", "settings", "sensors", "kpi", "simulator"];
    const basliklar = rotalar.map((r) => {
      const u = render(<AppShell activeRoute={r} onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
      const ad = within(u.getByTestId("kabuk-baslik-sol")).getByRole("header").props.children;
      u.unmount();
      return ad;
    });
    expect(basliklar).toEqual(adlar);
  });

  it("İngilizce: 'AI' · 'My cat'", async () => {
    __bayrakTestiAyarla(true);
    const u = setup();
    await act(async () => {
      await dilSec("en", depo);
    });
    expect(u.queryByLabelText("AI")).not.toBeNull();
    mockMod = "pet_owner";
    u.rerender(
      <AppShell activeRoute="dashboard" onRouteChange={jest.fn()}>
        <Text>içerik</Text>
      </AppShell>
    );
    expect(u.queryByLabelText("My cat")).not.toBeNull();
  });
});
