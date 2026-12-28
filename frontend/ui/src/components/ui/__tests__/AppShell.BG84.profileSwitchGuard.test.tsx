// Author: mertaygn, cglrgrkn
/**
 * BG84 (Y777 (4)) — seans sürerken profil menüsünden profil değişimi, çıkışla AYNI soruyu sorar; boştayken sormaz.
 * GERÇEK: AppShell + useTeardownGuard. SAHTE: ağ, onay yanıtı, canlı veri.
 */
const mockSira: string[] = [];
let mockCevap = true;
let mockDurdu = true;
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async (baslik: string, govde: string) => { mockSira.push(`onay:${baslik}|${govde}`); return mockCevap; }),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/exitStop", () => ({ stopForExit: async () => { mockSira.push("durdur"); return mockDurdu; } }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: async () => ({ confirmed: false, kartReddetti: false }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
const mockProfilYaz = jest.fn((m: string) => mockSira.push(`profil:${m}`));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: mockProfilYaz }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Text } from "react-native";
import { AppShell } from "@/components/ui/AppShell";

const T = (k: string) => String(i18n.t(k as never));
const bos = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const suren = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };
const sec = async (ad: string) => {
  const u = render(<AppShell activeRoute="dashboard" title="T" subtitle="S" onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>);
  await act(async () => { fireEvent.press(u.getByLabelText("Profil değiştir")); });
  await act(async () => { fireEvent.press(u.getAllByText(ad).slice(-1)[0]); });
  return u;
};
const ARASTIRMA = () => T("kabuk.mod.arastirma");

beforeEach(() => { mockSira.length = 0; mockProfilYaz.mockClear(); mockCevap = true; mockDurdu = true; mockSnap = bos; });

it("KARŞIT: boştayken soru yok, profil hemen değişir ve menü kapanır", async () => {
  const u = await sec(ARASTIRMA());
  expect(mockSira).toEqual(["profil:researcher"]);
  expect(u.queryByTestId("profil-menu-kart")).toBeNull();
});

it("KRİTİK: seans sürerken önce sorulur; onaylanınca durdurulur, sonra profil değişir", async () => {
  mockSnap = suren;
  await sec(ARASTIRMA());
  expect(mockSira).toHaveLength(3);
  expect(mockSira[0]).toContain("Profil değiştirmek tüm durdurma kontrollerini ekrandan kaldırır");
  expect(mockSira.slice(1)).toEqual(["durdur", "profil:researcher"]);
});

it.each([["vazgeçilirse", false, true], ["durdurma doğrulanamazsa", true, false]])("KRİTİK: %s profil DEĞİŞMEZ", async (_ad, cevap, durdu) => {
  mockSnap = suren;
  mockCevap = cevap;
  mockDurdu = durdu;
  await sec(ARASTIRMA());
  expect(mockProfilYaz).not.toHaveBeenCalled();
});

it("KARŞIT: seçili profile yeniden dokunmak seans sürerken de soru sormaz, seansı durdurmaz", async () => {
  mockSnap = suren;
  const u = await sec(T("kabuk.mod.veteriner"));
  expect(mockSira).toEqual([]);
  expect(u.queryByTestId("profil-menu-kart")).toBeNull();
});
