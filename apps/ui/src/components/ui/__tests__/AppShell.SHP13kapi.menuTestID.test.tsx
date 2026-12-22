// Author: mertaygn, cglrgrkn
/**
 * SHP-13 KAPI (istem 136 G5-K) — ekran taraması (`scripts/ekran_taramasi.py`, tara.py'nin depo hâli) gezinmeyi MENÜ ADIYLA DEĞİL testID ile
 * yapar: UX-072 (menü 10 → 6) / UX-078 (Teşhis → Yapay zekâ) adları değişince ölçü sahte boş dönmesin. G8 öğreticisi de aynı kimlikleri kullanır.
 * SÖZLEŞME: her rota öğesi `menu-<rota>` (kenar çubuğu, ray, alt menü, "Daha Fazla" sayfası), "Daha Fazla" `menu-daha-fazla`, çıkış `menu-cikis`.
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
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockKabuk: "bottom" | "rail" | "sidebar" = "sidebar";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "sidebar" ? m.sahteMasaustu() : mockKabuk === "rail" ? m.sahteRay() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import type { RouteKey } from "@/types/domain";

const ROTALAR: RouteKey[] = ["ai", "dashboard", "control", "patients", "sensors", "history", "kpi", "simulator", "ai_history", "settings"];
const ciz = (git = jest.fn()) =>
  render(
    <AppShell activeRoute="dashboard" title="T" subtitle="S" onRouteChange={git}>
      <Text>içerik</Text>
    </AppShell>,
  );

beforeEach(() => {
  mockKabuk = "sidebar";
});

describe("SHP-13 KAPI — menü öğelerinin kalıcı testID'leri", () => {
  it.each(["sidebar", "rail"] as const)("KRİTİK: %s — veterinerin 10 rotası (seyrekler 'Daha fazla' açılınca) + çıkış testID taşır, basış o rotaya gider", (k) => {
    mockKabuk = k;
    const git = jest.fn();
    const u = ciz(git);
    // UX-072: seyrek ekranlar "Daha fazla" grubunun altında — grup açılınca kimlikleri aynı.
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    for (const r of ROTALAR) expect(u.queryByTestId(`menu-${r}`)).not.toBeNull();
    expect(u.queryByTestId("menu-cikis")).not.toBeNull();
    fireEvent.press(u.getByTestId("menu-control"));
    expect(git).toHaveBeenCalledWith("control");
  });

  it("KRİTİK: telefon — alt menüdeki 4 rota + 'Daha Fazla'; sayfa açılınca kalan rotalar + çıkış testID taşır", () => {
    mockKabuk = "bottom";
    const git = jest.fn();
    const u = ciz(git);
    // UX-111: alt menü Ana Ekran · Seans · Hastalar · Geçmiş; Yapay zekâ ve Ayarlar çekmecede.
    for (const r of ["dashboard", "control", "patients", "history"]) expect(u.queryByTestId(`menu-${r}`)).not.toBeNull();
    expect(u.queryByTestId("menu-daha-fazla")).not.toBeNull();
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    for (const r of ["ai", "sensors", "kpi", "simulator", "ai_history", "settings"]) expect(u.queryByTestId(`menu-${r}`)).not.toBeNull();
    expect(u.queryByTestId("menu-cikis")).not.toBeNull();
    fireEvent.press(u.getByTestId("menu-kpi"));
    expect(git).toHaveBeenCalledWith("kpi");
  });
});
