// Author: mertaygn, cglrgrkn
/**
 * DIL-1 KAPI (Y565, SAHİP ONAYLI; G5b grup 1) — yeni ana ekranlar / menü (UX-072) yapılırken GİRİŞ (`AuthScreen`) ve PROFİL SEÇİMİ
 * (`WelcomeScreen`) ekranındaki dil düğmesi (`LangPicker`) yerinde KALIR ve İLK GÖRÜNÜMDE (kaydırmasız) durur: ekranın kaydırma içeriğinde
 * ilk öğe (yalnız acil durdurma mandal bandı önünde olabilir), giriş formunun / profil kartlarının ÖNÜNDE. Silinir ya da forma / kartların
 * altına taşınırsa KIRMIZI. Ayarlar'daki "Dil / Language" kartının kapısı: SettingsLangCard.I18N0.web.test.tsx (o da KALIR).
 * Yalnız TEST — LangPicker / AuthScreen / WelcomeScreen ürün dosyaları bu maddede DEĞİŞMEZ (SERIT-ATAMA §2).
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
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/VersionGapBanner", () => ({ VersionGapBanner: () => null }));
jest.mock("@/components/domain/RecoveryCodeBanner", () => ({ RecoveryCodeBanner: () => null }));
jest.mock("@/components/domain/MobileUpdateBanner", () => ({ MobileUpdateBanner: () => null }));
jest.mock("@/components/domain/RecordDbBand", () => ({ RecordDbBand: () => null }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useKeyboard", () => ({
  useKeyboard: () => ({ acik: false, yukseklik: 0 }),
  KAV_BEHAVIOR_PENCERE: undefined,
  KAV_BEHAVIOR_MODAL: undefined,
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));
let mockSnap: any = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "op@klinik.com" }, logout: jest.fn() }),
}));
jest.mock("@/context/EntitlementContext", () => ({
  useEntitlement: () => ({ tier: "pro", trialing: false, trialDaysLeft: 0, realtime: true, research: true }),
}));
jest.mock("@/services/supabaseAuth", () => ({
  signUpUser: jest.fn(async () => ({ ok: true })),
  signInUser: jest.fn(async () => ({ ok: true })),
  sendPasswordReset: jest.fn(async () => ({ ok: true })),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { Text, TextInput } from "react-native";
import i18n from "i18next";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { AuthScreen } from "@/screens/AuthScreen";
import { __bayrakTestiAyarla } from "@/i18n/lang";
// tsc: `react-test-renderer`in tip paketi kurulu DEĞİL (paket kurulmaz) → öğe tipi RNTL dönüşünden türetilir.
type ReactTestInstance = ReturnType<ReturnType<typeof render>["getByTestId"]>;

mockSnap = { stm: "online", coils: [{ id: 1, running: false, connected: true }], activeTreatment: { isActive: false } };

beforeEach(() => __bayrakTestiAyarla(true));
afterEach(() => __bayrakTestiAyarla(null));

type U = ReturnType<typeof render>;
/** Ağaç sırası (önce-derinlik) — ekranda yukarıdan aşağı dizilişin yapısal karşılığı. */
const sira = (u: U): ReactTestInstance[] => u.UNSAFE_root.findAll(() => true);
const ilkIndeks = (u: U, kosul: (n: ReactTestInstance) => boolean) => sira(u).findIndex(kosul);
const dilSeciciMi = (n: ReactTestInstance) => n.props.testID === "dil-secici";
/** "İlk görünüm" ölçüsünün yapısal karşılığı (jsdom yerleşim ölçmez): dil seçiciden ÖNCE çizilen yazı sayısı. Üst satırda yalnız e-posta
 *  (profil seçimi) ya da hiçbir şey (giriş); forma / kartların altına taşınırsa onlarca yazı öne geçer. */
function oncekiYaziSayisi(u: U): number {
  const s = sira(u);
  const dil = s.findIndex(dilSeciciMi);
  return s.slice(0, dil).filter((n) => n.type === Text && typeof n.props.children === "string" && n.props.children.trim() !== "").length;
}

describe("DIL-1 — giriş ve profil seçimi ekranında dil düğmesi yerinde, ilk görünümde", () => {
  it("KRİTİK: Giriş (AuthScreen) — dil seçici var, e-posta / şifre alanlarından ÖNCE, kaydırma içeriğinin ilk satırlarında", async () => {
    const u = render(<AuthScreen />);
    await act(async () => {});
    const dil = ilkIndeks(u, dilSeciciMi);
    const ilkAlan = ilkIndeks(u, (n) => n.type === TextInput);
    expect(dil).toBeGreaterThanOrEqual(0);
    expect(ilkAlan).toBeGreaterThan(dil);
    expect(oncekiYaziSayisi(u)).toBeLessThanOrEqual(2); // yalnız (varsa) mandal bandı önünde
  });

  it("KRİTİK: Profil seçimi (WelcomeScreen) — dil seçici var, üç profil kartından ÖNCE, kaydırma içeriğinin ilk satırlarında", async () => {
    const u = render(<WelcomeScreen />);
    await act(async () => {});
    const dil = ilkIndeks(u, dilSeciciMi);
    const etiketler = ["giris.hosGeldin.sahipProfilEtiketi", "giris.hosGeldin.veterinerProfilEtiketi", "giris.hosGeldin.arastirmaProfilEtiketi"]
      .map((a) => (i18n.t as unknown as (k: string) => string)(a));
    const ilkKart = ilkIndeks(u, (n) => typeof n.props.accessibilityLabel === "string" && etiketler.includes(n.props.accessibilityLabel));
    expect(dil).toBeGreaterThanOrEqual(0);
    expect(ilkKart).toBeGreaterThan(dil);
    expect(oncekiYaziSayisi(u)).toBeLessThanOrEqual(2); // üst satırda yalnız oturumun e-postası
  });

  it("dil seçicinin iki seçeneği (Türkçe · English) ikisinde de dokunulabilir", async () => {
    for (const Ekran of [AuthScreen, WelcomeScreen]) {
      const u = render(<Ekran />);
      await act(async () => {});
      expect(u.getByTestId("dil-secici-tr")).toBeTruthy();
      expect(u.getByTestId("dil-secici-en")).toBeTruthy();
      u.unmount();
    }
  });
});
