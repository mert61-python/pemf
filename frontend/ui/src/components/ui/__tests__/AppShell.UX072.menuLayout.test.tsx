// Author: mertaygn, cglrgrkn
/**
 * UX-072 (+109 / +111; Y562 karar 1 — taslak `ZINCIR\ux\taslak\ux3\png\ana-{V,A,S}-ideal-1*`) KAPI — menü 10 → 6 + "Daha fazla".
 *  - Veteriner kenar çubuğu / ray: Ana Ekran · Seans · Hastalar · Yapay zekâ · Geçmiş · Ayarlar, seyrek ekranlar (Sensörler · Raporlar · Simülasyon;
 *    AI Geçmişi B4'ten beri Geçmiş'in sekmesi) "Daha fazla" ALTINDA (kapalı; etkin ekran içindeyse açık). Araştırma: Deney (AI Pro) · Örnekler · Analizler (rayda "Deney").
 *  - Telefon alt menüsü (UX-111; Y806, sahip 30-12): Ana Ekran · Seans · Hastalar · Yapay zekâ + "Daha Fazla" (Geçmiş · Ayarlar · seyrekler · Çıkış).
 *    Araştırmada 4. yer «Analizler». Yan çevrik telefonun alçak rayı aynı sırayı izler.
 *  - Ev sahibi (UX-109): Kedim · Hayvanlarım · Geçmiş · Ayarlar — "Daha Fazla" YOK, başlıktaki Ayarlar dişlisi YOK; cihaz / seans ekranı menüde HİÇ yok.
 * GERÇEK AppShell + GERÇEK i18n kataloğu + GERÇEK `config/access`; sahte olan yalnız bağlamlar ve kabuk süsleri.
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
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockKabuk: "bottom" | "rail" | "sidebar" = "sidebar";
let mockAlcak = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockKabuk === "sidebar" ? m.sahteMasaustu() : mockKabuk === "rail" ? m.sahteRay(mockAlcak ? { width: 824, height: 384, isShort: true, isLandscapePhone: true } : undefined) : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
let mockMod: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import type { RouteKey } from "@/types/domain";
// tsc: `react-test-renderer`in tip paketi kurulu DEĞİL (paket kurulmaz) → öğe tipi RNTL dönüşünden türetilir.
type ReactTestInstance = ReturnType<ReturnType<typeof render>["getByTestId"]>;

const ciz = (aktif: RouteKey = "dashboard", git = jest.fn()) =>
  render(
    <AppShell activeRoute={aktif} onRouteChange={git}>
      <Text>içerik</Text>
    </AppShell>,
  );

type U = ReturnType<typeof ciz>;
/** Ağaçtaki SIRAYLA `menu-*` kimlikleri (aynı kimlik iki kez sayılmaz). */
function menuSirasi(u: U): string[] {
  const ids = u.UNSAFE_root
    .findAll((n: ReactTestInstance) => typeof n.props.testID === "string" && n.props.testID.startsWith("menu-") && typeof n.type !== "string")
    .map((n: ReactTestInstance) => n.props.testID as string);
  return ids.filter((id: string, i: number) => ids.indexOf(id) === i);
}
/** Görünen ad (kenar çubuğunda tam ad, rayda / alt menüde kısa ad). */
const ad = (u: U, rota: string) => {
  const metinler = u.getByTestId(`menu-${rota}`).findAll((n: ReactTestInstance) => n.type === Text).map((n: ReactTestInstance) => n.props.children);
  return metinler.join("");
};

beforeEach(() => {
  mockKabuk = "sidebar";
  mockAlcak = false;
  mockMod = "veterinarian";
});

describe("UX-072 — kenar çubuğu: 6 ana öğe + 'Daha fazla'", () => {
  it("KRİTİK: veteriner — sıra Ana Ekran · Seans · Hastalar · Yapay zekâ · Geçmiş · Ayarlar · Daha fazla · Çıkış; seyrekler kapalı grupta", () => {
    const u = ciz();
    expect(menuSirasi(u)).toEqual([
      "menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-gecmis", "menu-settings", "menu-daha-fazla", "menu-cikis",
    ]);
    expect(ad(u, "control")).toBe("Seans");
    expect(ad(u, "gecmis")).toBe("Geçmiş");
    expect(ad(u, "ai")).toBe("Yapay zekâ");
    expect(u.getByTestId("menu-daha-fazla").props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
  });

  it("KRİTİK: 'Daha fazla'ya basınca seyrek ekranlar grubun ALTINDA açılır, basış rotaya gider; ikinci basış kapatır", () => {
    const git = jest.fn();
    const u = ciz("dashboard", git);
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(menuSirasi(u)).toEqual([
      "menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-gecmis", "menu-settings", "menu-daha-fazla",
      "menu-sensors", "menu-kpi", "menu-simulator", "menu-cikis",
    ]);
    expect(u.getByTestId("menu-daha-fazla").props.accessibilityState).toEqual(expect.objectContaining({ expanded: true }));
    fireEvent.press(u.getByTestId("menu-kpi"));
    expect(git).toHaveBeenCalledWith("kpi");
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(u.queryByTestId("menu-kpi")).toBeNull();
  });

  it("etkin ekran grubun içindeyse (Raporlar) grup AÇIK çizilir — kullanıcı nerede olduğunu görür", () => {
    const u = ciz("kpi");
    expect(u.queryByTestId("menu-kpi")).not.toBeNull();
    expect(u.getByTestId("menu-kpi").props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
  });

  it("araştırma — Deney (AI Pro) · Örnekler · Analizler; rayda kısa 'Deney', sesli okuma tam ad", () => {
    mockMod = "researcher";
    let u = ciz();
    expect(menuSirasi(u).slice(0, 6)).toEqual(["menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-gecmis", "menu-settings"]);
    expect(ad(u, "control")).toBe("Deney (AI Pro)");
    expect(ad(u, "patients")).toBe("Örnekler");
    expect(ad(u, "ai")).toBe("Analizler");
    u.unmount();
    mockKabuk = "rail";
    u = ciz();
    expect(ad(u, "control")).toBe("Deney");
    expect(u.getByTestId("menu-control").props.accessibilityLabel).toBe("Deney (AI Pro)");
  });

  it("KRİTİK: ev sahibi — Kedim · Hayvanlarım · Geçmiş · Ayarlar · Çıkış; 'Daha fazla' ve cihaz / seans ekranı YOK", () => {
    mockMod = "pet_owner";
    const u = ciz("ai");
    expect(menuSirasi(u)).toEqual(["menu-ai", "menu-patients", "menu-gecmis", "menu-settings", "menu-cikis"]);
    expect(ad(u, "ai")).toBe("Kedim");
    expect(ad(u, "patients")).toBe("Hayvanlarım");
    expect(ad(u, "gecmis")).toBe("Geçmiş");
    for (const r of ["dashboard", "control", "sensors", "kpi", "simulator"]) expect(u.queryByTestId(`menu-${r}`)).toBeNull();
  });
});

describe("UX-111 / UX-109 — telefon alt menüsü", () => {
  it.each([["veterinarian", "Yapay zekâ"], ["researcher", "Analizler"]] as const)("KRİTİK (Y806): %s — alt menünün 4. yeri «%s»; Geçmiş «Daha Fazla» çekmecesinin başında", (mod, aiAdi) => {
    mockKabuk = "bottom";
    mockMod = mod;
    const git = jest.fn();
    const u = ciz("dashboard", git);
    expect(menuSirasi(u)).toEqual(["menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-daha-fazla"]);
    expect(ad(u, "ai")).toBe(aiAdi);
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(menuSirasi(u)).toEqual([
      "menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-daha-fazla",
      "menu-gecmis", "menu-settings", "menu-sensors", "menu-kpi", "menu-simulator", "menu-cikis",
    ]);
    fireEvent.press(u.getByTestId("menu-gecmis"));
    expect(git).toHaveBeenCalledWith("gecmis");
    fireEvent.press(u.getByTestId("menu-ai"));
    expect(git).toHaveBeenLastCalledWith("ai");
  });

  it("KRİTİK (Y806): yan çevrik telefonun alçak rayı da aynı dört öğeyle başlar; Geçmiş açılır grupta", () => {
    mockKabuk = "rail";
    mockAlcak = true;
    const u = ciz();
    expect(menuSirasi(u)).toEqual(["menu-dashboard", "menu-control", "menu-patients", "menu-ai", "menu-daha-fazla"]);
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(menuSirasi(u).slice(5)).toEqual(["menu-gecmis", "menu-settings", "menu-sensors", "menu-kpi", "menu-simulator", "menu-cikis"]);
  });

  it("KRİTİK: ev sahibi — alt menü Kedim · Hayvanlarım · Geçmiş · Ayarlar, 'Daha Fazla' YOK, başlıkta Ayarlar dişlisi YOK, çıkış profil menüsünde", () => {
    mockKabuk = "bottom";
    mockMod = "pet_owner";
    const u = ciz("ai");
    expect(menuSirasi(u)).toEqual(["menu-ai", "menu-patients", "menu-gecmis", "menu-settings"]);
    expect(u.queryByTestId("menu-daha-fazla")).toBeNull();
    // Ayarlar'a giden TEK yol alt menüdeki öğe (başlıktaki dişli de aynı etiketi taşırdı).
    const ayarlar = u.getAllByLabelText("Ayarlar").filter((n) => n.props.testID !== "menu-settings");
    expect(ayarlar).toHaveLength(0);
    fireEvent.press(u.getByLabelText("Profil değiştir"));
    expect(u.getByText("Çıkış Yap")).toBeTruthy();
  });

  // Onaylı tasarım (s. 140): telefonun üst çubuğunda dişli yok; Ayarlar çekmecede, iki dokunuş.
  it("KRİTİK: veteriner telefonda Ayarlar 'Daha Fazla' çekmecesinde; başlıkta ikinci bir Ayarlar düğmesi yok", () => {
    mockKabuk = "bottom";
    const u = ciz();
    expect(u.queryAllByLabelText("Ayarlar")).toHaveLength(0);
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    expect(u.getAllByLabelText("Ayarlar").map((n) => n.props.testID)).toEqual(["menu-settings"]);
  });
});

describe("TESTID-G8 — öğretici hedefleri (V1–V7 / VT1–VT4 menü adımları) kalıcı kimlikle, ADA bağlı değil", () => {
  it.each(["sidebar", "rail", "bottom"] as const)("%s — menü öğeleri `menu-<rota>`, grup `menu-daha-fazla`, çıkış `menu-cikis`, alt menü `kabuk-alt-menu`", (k) => {
    mockKabuk = k;
    const u = ciz();
    fireEvent.press(u.getByTestId("menu-daha-fazla"));
    for (const r of ["dashboard", "control", "patients", "ai", "gecmis", "settings", "sensors", "kpi", "simulator"]) {
      expect(u.queryByTestId(`menu-${r}`)).not.toBeNull();
    }
    expect(u.queryByTestId("menu-cikis")).not.toBeNull();
    expect(u.queryByTestId("kabuk-alt-menu") !== null).toBe(k === "bottom");
  });
});
