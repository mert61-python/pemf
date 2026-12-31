// Author: mertaygn, cglrgrkn
/**
 * Ekranlar arası bağlantı kapalı modüle gidemez: açık olan ekranda kalınır ve neden söylenir (2.4.5 · Y839). GERÇEK: AuthGate, MainRouter,
 * AppNavProvider, `useOpenRoute`. SAHTE: kabuk, ekranlar, canlı veri; hak bilgisi `accessRig`ten.
 */
import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

const mockAuth = { session: { email: "a@klinik.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth, AuthProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/context/AccessContext", () => ({ ...jest.requireActual("@/context/AccessContext"), AccessProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", activeTreatment: { isActive: false }, coils: [] }, wsConnected: true, haveRealData: true }),
  LiveDataProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, OperatorProvider: ({ children }: { children: React.ReactNode }) => children }));
let mockShellRoute: string | null = null;
const mockDrawn: string[] = [];
jest.mock("@/components/ui/AppShell", () => ({ AppShell: ({ children, activeRoute }: { children: React.ReactNode; activeRoute: string }) => { mockShellRoute = activeRoute; mockDrawn.push(activeRoute); return children; } }));
jest.mock("@/screens/DashboardScreen", () => ({
  DashboardScreen: () => {
    const { Text: T } = jest.requireActual("react-native");
    const { navigateTo } = jest.requireActual("@/context/AppNavContext").useAppNav();
    return <T onPress={() => navigateTo("simulator")}>simülasyona git</T>;
  },
}));
jest.mock("@/lazyScreens", () => {
  const asil = jest.requireActual("@/lazyScreens").tembelEkranlar;
  const { Text: T } = jest.requireActual("react-native");
  const SimulatorScreen = () => <T>SİMÜLASYON</T>;
  return { tembelEkranlar: { ...asil, DemaSimulatorScreen: () => Promise.resolve({ default: SimulatorScreen }) } };
});
jest.mock("@/screens/WelcomeScreen", () => ({
  WelcomeScreen: () => {
    const { Text: T } = jest.requireActual("react-native");
    const { setUserMode } = jest.requireActual("@/context/UserModeContext").useUserMode();
    return <T onPress={() => setUserMode("veterinarian")}>Veteriner seç</T>;
  },
}));
const mockInvites = jest.fn(async () => [{ id: "i1", clinic: "Mavi Klinik", role: "technician", leaves: null }]);
jest.mock("@/services/clinicTeam", () => ({ ...jest.requireActual("@/services/clinicTeam"), readMyInvites: () => mockInvites() }));
jest.mock("@/screens/AuthScreen", () => ({ AuthScreen: () => null }));

import { AuthGate } from "@/PemfApp";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { give, Rights } from "@/context/__tests__/accessRig";
import { lockOf } from "@/services/__tests__/accessBody";

const settle = () => act(async () => {});
beforeEach(() => { mockDrawn.length = 0; });

it("KRİTİK: klinik çağrısı kartı açılış ekranında çıkar, başka ekranda çizilmez; kilit kapalıyken sorulmaz", async () => {
  const u = render(<Rights><ToastProvider><AuthGate /></ToastProvider></Rights>);
  fireEvent.press(u.getByText("Veteriner seç"));
  await settle();
  expect([mockInvites.mock.calls.length, !!u.queryByTestId("klinik-cagrisi")]).toEqual([0, false]);
  give({});
  await settle();
  expect(u.getByTestId("klinik-cagrisi")).toBeTruthy();
  fireEvent.press(u.getByText("simülasyona git"));
  await settle();
  expect(!!u.queryByTestId("klinik-cagrisi")).toBe(false);
});

it("KRİTİK: kilitliyken bağlantı ana ekranda bırakır ve nedeni yazar; hak gelince aynı bağlantı açar; açık ekran kapanınca ana ekrana döner", async () => {
  const u = render(<Rights><ToastProvider><AuthGate /><Text>kök</Text></ToastProvider></Rights>);
  fireEvent.press(u.getByText("Veteriner seç"));
  await settle();
  give({ locks: { simulasyon: lockOf("module_not_licensed", "user_not_granted") } });
  fireEvent.press(u.getByText("simülasyona git"));
  await settle();
  expect([mockDrawn.includes("simulator"), mockShellRoute, !!u.queryByText("SİMÜLASYON")]).toEqual([false, "dashboard", false]); // bir çizim bile kurulmaz
  expect(u.getByText("Simülasyon kliniğinizde var, size açılmamış. Klinik yöneticinizden açmasını isteyin.")).toBeTruthy();
  give({});
  fireEvent.press(u.getByText("simülasyona git"));
  await settle();
  expect(mockShellRoute).toBe("simulator");
  expect(u.getByText("SİMÜLASYON")).toBeTruthy();
  give({ locks: { simulasyon: lockOf("module_not_licensed", "expired") } });
  await settle();
  expect([mockShellRoute, !!u.queryByText("SİMÜLASYON")]).toEqual(["dashboard", false]);
});
