// Author: mertaygn, cglrgrkn
/**
 * UX-066 / UX-096 / UX-097 (Y562 karar 7, istem 136 G5-K) — KABUĞUN kurtarma bandı yerleşim kararı.
 * ÖLÇÜLEN (istem 134 UX2): telefonda bant içerik kaydırıcısının DIŞINDA, her ekranda 270 px (%33); klavye açılınca (300 px) içerik ~110 px'e
 * iniyor, belirti formunda "Yaş" / yeni hasta formunda "Hasta Adı" kutusu görünmüyordu (UX-097).
 * SÖZLEŞME:
 *  1. Kabuk satırı HİÇ çizmez: satır içeriğin içindedir (kaydırmayla gider) ve yalnız profilin açılış ekranındadır (tasarım s. 10, 113) —
 *     yeri, HER PROFİLDE oluşu (INC-A-3) ve klavye kuralı: `src/__tests__/MainRouter.TG2b.launchNotices`.
 *  2. UX-097 KAPISI: klavye açıkken (yerel uygulama) alt menü YOK — kutu + alanlar görünür kalır.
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
let mockYerel = true;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockYerel }));
jest.mock("@/components/domain/RecoveryCodeBanner", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    RecoveryCodeBanner: () => <Text testID="kurtarma-bant">bant</Text>,
  };
});
let mockKlavye = { acik: false, yukseklik: 0 };
jest.mock("@/hooks/useKeyboard", () => ({ useKeyboard: () => mockKlavye, KAV_BEHAVIOR_PENCERE: undefined, KAV_BEHAVIOR_MODAL: undefined }));
let mockMasaustu = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockMasaustu ? m.sahteMasaustu() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } }, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const ciz = () =>
  render(
    <AppShell activeRoute="patients" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>,
  );

beforeEach(() => {
  mockYerel = true;
  mockMasaustu = true;
  mockKlavye = { acik: false, yukseklik: 0 };
});

describe("UX-066 / UX-096 — kabuk yedek anahtarı satırını içeriğin dışında çizmez", () => {
  it.each([["cihazın kendi ekranı", true, true], ["telefon", false, false]])("KRİTİK: %s", (_ad, yerel, masaustu) => {
    mockYerel = yerel;
    mockMasaustu = masaustu;
    const u = ciz();
    expect(u.queryByText("içerik")).not.toBeNull(); // aparat: kabuk içeriği çizdi
    expect(u.queryAllByTestId("kurtarma-bant")).toHaveLength(0);
  });
});

describe("UX-097 KAPISI — klavye açıkken kutu görünür kalır", () => {
  it("KRİTİK: klavye açıkken (yerel uygulama, telefon) alt menü YOK; klavye kapalıyken VAR", () => {
    mockYerel = false;
    mockMasaustu = false;
    mockKlavye = { acik: true, yukseklik: 300 };
    const u = ciz();
    expect(u.queryByLabelText("Daha Fazla")).toBeNull();
    u.unmount();
    mockKlavye = { acik: false, yukseklik: 0 };
    expect(ciz().queryByLabelText("Daha Fazla")).not.toBeNull();
  });
});
