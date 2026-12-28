// Author: mertaygn, cglrgrkn
/**
 * INC-D-14 (DG5M-1, UX-070) — karşılama rozeti "İnternet yok — çalışmaya devam eder"i YALNIZ ağ hatasında gösterir; yetki reddi / çevrimdışı
 * devralınan oturumda (internet VAR olabilir) satır ÇİZİLMEZ. Onaylı tasarımda (s. 126) plan / gerçek zamanlı / eklenti rozetleri KALKTI: hak bilinse de çizilmez. Y58 özü AYNEN: hak doğrulanamadıysa yer tutucu "Başlangıç" / deneme / gerçek-zamanlı
 * iddiası YOK. Bağlamın nedeni tests: `context/__tests__/EntitlementContext.INCD14.dogrulamaNedeni.test.tsx`.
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
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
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
import { render } from "@testing-library/react-native";
import { WelcomeScreen } from "@/screens/WelcomeScreen";

const YER_TUTUCU = { tier: "baslangic", trialing: true, trialDaysLeft: 14, realtime: true, research: false };

it("KRITIK INC-D-14: ağ hatası → 'İnternet yok — çalışmaya devam eder'", () => {
  mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: "ag" };
  const u = render(<WelcomeScreen />);
  expect(u.queryByText("İnternet yok — çalışmaya devam eder")).not.toBeNull();
});

it.each(["yetki", "cevrimdisiOturum"])("KRITIK INC-D-14: neden '%s' (internet VAR olabilir) → rozet YOK, 'İnternet yok' YOK, yer tutucu hak YOK", (neden) => {
  mockHak = { ...YER_TUTUCU, dogrulanamadi: true, dogrulamaNedeni: neden };
  const u = render(<WelcomeScreen />);
  expect(u.queryByText(/İnternet yok/)).toBeNull();
  expect(u.queryByText(/Başlangıç|deneme|Gerçek zamanlı/i)).toBeNull();
});

it("KRİTİK SIRA (DA-38): abonelik okunurken, okununca ve doğrulanınca karşılamada plan / hak yazısı belirmez", () => {
  const steps = [
    { dogrulanamadi: false, dogrulamaNedeni: null, hakBekleniyor: true },
    { dogrulanamadi: false, dogrulamaNedeni: null, hakBekleniyor: false },
    { dogrulanamadi: false, dogrulamaNedeni: null, tier: "pro_plus", trialing: false },
  ];
  mockHak = { ...YER_TUTUCU, ...steps[0] };
  const u = render(<WelcomeScreen />);
  for (const step of steps) {
    mockHak = { ...YER_TUTUCU, ...step };
    u.rerender(<WelcomeScreen />);
    expect(u.queryAllByText(/Planınız|Pro\+|Başlangıç|Deneme|sıra beklemeden|eklentisi|İnternet yok/)).toHaveLength(0);
  }
});
