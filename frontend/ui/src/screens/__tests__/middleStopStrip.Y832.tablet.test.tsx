// Author: mertaygn, cglrgrkn
/**
 * Y832 karşıtı: «telefon ve tablet düzeni değişmez». Geniş tablette uygulama da sol menülü düzeni çizer (≥ 1100 px); ortadaki ACİL DURDUR şeridi
 * orada seans kartı ve menü altı çubuk çiziliyken de KALIR. Kural yalnız bilgisayarda (tarayıcı çizimi): middleStopStrip.Y832.web.test.tsx.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => jest.requireActual("@/hooks/__tests__/responsiveMock").sahteMasaustu() }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: true, treatment: { mode: "Manuel", frequencyHz: 40, intensityMt: 1, durationSec: 600 }, elapsedSec: 60, remainingSec: 540, loading: false,
    stopping: false, sessionStopping: false, stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), durdurmaTeyitsiz: () => false, dbSessionId: 7,
  }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "offline", patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
      activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 40, intensityMt: 1, remainingMin: 9, elapsedSec: 60, durationSec: 600 },
      coils: [{ id: 1, running: true, connected: true, frequencyHz: 40, dutyCycle: 20, measuredFields: [] }], notifications: [], system: {},
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, donanimBelirsiz: false, unreadCount: 0, reconnect: jest.fn(),
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" }, logout: jest.fn() }) }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { AppShell } from "@/components/ui/AppShell";
import { DashboardScreen } from "@/screens/DashboardScreen";

it("KRİTİK (Y832): geniş tablet uygulamasında kart ve menü altı çubuk çiziliyken şerit KALIR", async () => {
  const u = render(<AppShell activeRoute="dashboard" onRouteChange={jest.fn()}><DashboardScreen /></AppShell>);
  await act(async () => {});
  for (const id of ["kabuk-kenar-cubugu", "acil-durdur-cubugu", "ana-seans-karti", "ana-acil-durdur"]) expect(u.queryByTestId(id)).not.toBeNull();
});
