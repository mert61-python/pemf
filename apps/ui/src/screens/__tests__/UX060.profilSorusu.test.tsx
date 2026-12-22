// Author: mertaygn, cglrgrkn
/**
 * UX-060 (Y562, LİSTE-243-TAMAM) — uygulama kolu: profil ekranının sorusu "şimdi hangi kipte?" demeli. Başlatıcı "Kullanım profilinizi
 * seçin" (= ne KURULACAK), uygulama "Lütfen kullanım profilinizi seçin" diyordu → "zaten seçtim, yine mi?". Öneri (sahip onaylı):
 * uygulama "Bugün nasıl kullanacaksınız?" (EN "How will you use it today?"). Profil her açılışta sorulur kuralı KALIR; yalnız kurulu
 * profiller (`?profiles=`, `WelcomeScreen.installed.test.tsx`) AYNEN. Başlatıcı kolu C:G5-L.
 * ⚠️ MUTASYON: eski soru geri gelirse KIRMIZI.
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
// Y184: Karşılama'daki dil seçici `useToast` kullanır (uygulamada `app/_layout.tsx` ToastProvider her rotayı sarar).
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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
import { act, render } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const depo = { setItem: async () => undefined };
beforeEach(() => {
  mockHak = { tier: "baslangic", trialing: true, trialDaysLeft: 14, realtime: true, research: false, dogrulanamadi: false };
});
afterEach(async () => {
  await act(async () => {
    await dilSec("tr", depo);
  });
});
async function en() {
  await act(async () => {
    await dilSec("en", depo);
  });
}

describe("UX-060 — profil sorusu", () => {
  it("KRİTİK: TR 'Bugün nasıl kullanacaksınız?' — 'Lütfen kullanım profilinizi seçin' YOK", () => {
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("Bugün nasıl kullanacaksınız?")).toHaveLength(1);
    expect(u.queryAllByText("Lütfen kullanım profilinizi seçin")).toHaveLength(0);
  });

  it("EN 'How will you use it today?'", async () => {
    await en();
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText("How will you use it today?")).toHaveLength(1);
    expect(u.queryAllByText("Please select your usage profile")).toHaveLength(0);
  });
});
