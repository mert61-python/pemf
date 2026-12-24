// Author: mertaygn, cglrgrkn
/** INC-A-64 (3) — [Gösterim kipi] PROFİL SEÇİM EKRANINDA: gösterim kayıtlıysa çizilir ve basınca ilk adımın profili açılır; değilse çizilmez. */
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
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/SurumFarkiBanner", () => ({ SurumFarkiBanner: () => null }));
jest.mock("@/components/domain/RecoveryCodeBanner", () => ({ RecoveryCodeBanner: () => null }));
jest.mock("@/components/domain/MobileUpdateBanner", () => ({ MobileUpdateBanner: () => null }));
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
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "a@b.com" } }) }));
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => ({ acik: false, yukseklik: 0 }), KAV_BEHAVIOR_PENCERE: undefined, KAV_BEHAVIOR_MODAL: undefined }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ tier: "pro", trialing: false, trialDaysLeft: 0, realtime: true, research: true }) }));
const mockKip = jest.fn();
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: null, setUserMode: mockKip }) }));

import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { gosterimIsteginiAl, gosterimiBosalt, gosterimKaydet } from "@/ogretici/gosterim";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

beforeEach(gosterimiBosalt);

it("kayıtlı gösterim → düğme; basınca istek + ilk adımın profili", () => {
  gosterimKaydet("masaustu", {
    id: "g", baslik: () => "g", ekranlar: [], adimlar: [{ id: "1", ekran: null, hedef: null, metin: () => "x", beklenen: "ileri", profil: "veterinarian" }],
  });
  const u = render(<WelcomeScreen />);
  fireEvent.press(u.getByTestId("gosterim-kipi"));
  expect(mockKip.mock.calls).toEqual([["veterinarian"]]);
  expect(gosterimIsteginiAl()).toBe(true);
});

it("kayıt yoksa düğme yok (profil kartları aynen)", () => {
  const u = render(<WelcomeScreen />);
  expect(u.queryAllByTestId("gosterim-kipi")).toHaveLength(0);
  expect(u.queryAllByLabelText("Veteriner Hekim profili")).toHaveLength(1);
});
