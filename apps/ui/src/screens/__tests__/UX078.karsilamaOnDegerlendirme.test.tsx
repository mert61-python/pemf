// Author: mertaygn, cglrgrkn
/**
 * UX-078 (Y562 karar 8, LİSTE-243-TAMAM) — giris.json kolu: ev sahibi profil kartı "akıllı teşhis" diyordu; uyarı "ön değerlendirmedir,
 * kesin tanı değildir". Tıbbi tanı iddiası YOK → "yapay zekâ ön değerlendirmesi" (EN "AI preliminary assessment"; terim A:G5-K
 * `tools/i18n/terimler.json` "ön değerlendirme" ↔ "preliminary assessment", 'diagnosis' yazılmaz). Kart açıklaması + ekran okuyucu ipucu.
 * Menü / sayfa başlığı A:G5-K, ai.json B:G5-AI, başlatıcı C:G5-L, site YAPILMAZ.
 * ⚠️ MUTASYON: "teşhis" / "diagnosis" geri gelirse KIRMIZI.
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

describe("UX-078 — karşılama ekranında 'teşhis' yok", () => {
  it("KRİTİK: TR ev sahibi kartı ve ipucu 'yapay zekâ ön değerlendirmesi'; ekranda 'teşhis' geçmez", () => {
    const u = render(<WelcomeScreen />);
    expect(
      u.queryAllByText(
        "Kamerayla yapay zekâ ön değerlendirmesi yapın, hayvanlarınızın kayıtlarını tutun ve analiz geçmişini görün. Karmaşık ayarlarla uğraşmayın.",
      ),
    ).toHaveLength(1);
    expect(u.queryAllByText(/teşhis/i)).toHaveLength(0);
    expect(u.queryAllByHintText(/teşhis/i)).toHaveLength(0);
    expect(u.queryAllByHintText(/yapay zekâ ön değerlendirmesi/)).toHaveLength(1);
  });

  it("KRİTİK: EN 'AI preliminary assessment'; 'diagnosis' geçmez", async () => {
    await en();
    const u = render(<WelcomeScreen />);
    expect(u.queryAllByText(/^Use the camera for an AI preliminary assessment/)).toHaveLength(1);
    expect(u.queryAllByText(/diagnos/i)).toHaveLength(0);
    expect(u.queryAllByHintText(/diagnos/i)).toHaveLength(0);
  });
});
