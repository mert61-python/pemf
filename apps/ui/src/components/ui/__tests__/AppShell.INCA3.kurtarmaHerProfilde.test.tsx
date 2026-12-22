// Author: mertaygn, cglrgrkn
/**
 * INC-A-3 (erken inceleme A-G5K-1 dogruluk, ORTA · UX-066 / UX-096 · Y562 karar 7) — telefon / LAN ekranında kurtarma satırı HER PROFİLDE.
 * SAHİP (ZINCIR/ux/SORULAR.md soru 7, Y562 "hepsi önerilen"): (a) "Telefonda HER PROFİLDE tek satır" SEÇİLDİ; (b) "ev sahibinde hiç"
 * REDDEDİLDİ. Kabuk satırı ev sahibine `evSahibi` ile gizletiyordu (eski UX-096 önerisi) → sahip kararına aykırı.
 * Gerçek: `AppShell` + `RecoveryCodeBanner`. Sahte: kurtarma durumu (warn), backend konumu (telefon / LAN), bağlamlar.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (yol: string, fb: unknown) => (yol === "/system/recovery-status" ? { warn: true } : (fb ?? null))),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.20:8000/api" } }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon(),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false }, notifications: [], system: {} },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockKip = "pet_owner";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "s@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";

const SATIR = "Bilgisayarda bekleyen güvenlik işi var ›";

async function ciz() {
  const u = render(
    <AppShell activeRoute="ai" title="T" subtitle="" onRouteChange={jest.fn()}>
      <Text>icerik</Text>
    </AppShell>,
  );
  await act(async () => {});
  await act(async () => {});
  return u;
}

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("INC-A-3 — telefon / LAN ekranında kurtarma satırı HER PROFİLDE (Y562 karar 7 a)", () => {
  it.each(["pet_owner", "veterinarian", "researcher"])("KRİTİK: %s profilinde satır VAR", async (kip) => {
    mockKip = kip;
    const u = await ciz();
    expect(u.queryByText("icerik")).not.toBeNull(); // aparat: kabuk içeriği çizdi
    expect(u.queryByText(SATIR)).not.toBeNull();
  });
});
