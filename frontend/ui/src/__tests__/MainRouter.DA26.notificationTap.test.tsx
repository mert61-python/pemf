// Author: mertaygn, cglrgrkn
/**
 * DA-26 (INC-D-82 K-d62) — `PemfApp.MainRouter` BAĞI: telefon bildirimine dokunuş GERÇEK yönlendiricide ilgili ekranı açar; o ekran ZATEN açıksa
 * yeniden kurulur (sekme isteği yalnız kurulurken okunur). Seans ekranı açıkken yeniden KURULMAZ — süren seansın kartı yerinde kalır.
 * GERÇEK: AuthGate, MainRouter, AppNavProvider, useBildirimDokunma, dokunmaDinle. Sahte: telefonun bildirim modülü, kabuk, ekranlar.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

const mockKurulum: Record<string, number> = {};
let mockDokun: (yanit: unknown) => void;
function mockSahteEkran(ad: string) {
  return () => {
    const R = require("react");
    const { Text: T } = require("react-native");
    R.useEffect(() => { mockKurulum[ad] = (mockKurulum[ad] ?? 0) + 1; }, []);
    return R.createElement(T, { testID: `ekran-${ad}` }, ad);
  };
}
jest.mock("@/services/bildirimKoprusu", () => ({
  ...jest.requireActual("@/services/bildirimKoprusu"),
  dokunmaDinle: (fn: (h: string) => void) => {
    const mod = {
      addNotificationResponseReceivedListener: (g: (y: unknown) => void) => { mockDokun = g; return { remove: () => undefined }; },
      getLastNotificationResponse: () => null,
    };
    return jest.requireActual("@/services/bildirimKoprusu").dokunmaDinle(fn, mod);
  },
}));
const mockAuth = { session: { email: "a@klinik.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth, AuthProvider: ({ children }: any) => children }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { activeTreatment: { isActive: false }, coils: [] } }),
  LiveDataProvider: ({ children }: any) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: any) => children }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, OperatorProvider: ({ children }: any) => children }));
jest.mock("@/components/ui/AppShell", () => ({ AppShell: ({ children }: any) => children }));
jest.mock("@/screens/DashboardScreen", () => ({ DashboardScreen: mockSahteEkran("dashboard") }));
jest.mock("@/screens/GecmisScreen", () => ({ GecmisScreen: mockSahteEkran("gecmis") }));
jest.mock("@/tembelEkranlar", () => {
  const asil = jest.requireActual("@/tembelEkranlar").tembelEkranlar;
  return { tembelEkranlar: { ...asil, ControlScreen: () => Promise.resolve({ default: mockSahteEkran("control") }) } };
});
jest.mock("@/screens/WelcomeScreen", () => {
  const R = require("react");
  const { Text: T } = require("react-native");
  const { useUserMode } = require("@/context/UserModeContext");
  return {
    WelcomeScreen: () => {
      const { setUserMode } = useUserMode();
      return R.createElement(T, { onPress: () => setUserMode("veterinarian") }, "Veteriner seç");
    },
  };
});
jest.mock("@/screens/AuthScreen", () => ({ AuthScreen: () => null }));

import { AuthGate } from "@/PemfApp";
import { ToastProvider } from "@/components/ui/ToastProvider";

let sira = 0;
const dokun = async (hedef: string) => {
  await act(async () => { mockDokun({ notification: { date: ++sira, request: { identifier: "pemf-x", content: { data: { hedef } } } } }); });
  await act(async () => {});
};

it("KRİTİK: dokunuş ilgili ekranı açar; açık Geçmiş yeniden kurulur, açık Seans ekranı KURULMAZ", async () => {
  const u = render(<ToastProvider><AuthGate /></ToastProvider>);
  fireEvent.press(u.getByText("Veteriner seç"));
  await act(async () => {});
  expect(u.getByTestId("ekran-dashboard")).toBeTruthy();
  await dokun("gecmis");
  expect(u.getByTestId("ekran-gecmis")).toBeTruthy();
  expect(mockKurulum.gecmis).toBe(1);
  await dokun("gecmis");
  expect(mockKurulum.gecmis).toBe(2);
  await dokun("kontrol");
  expect(u.getByTestId("ekran-control")).toBeTruthy();
  expect(mockKurulum.control).toBe(1);
  await dokun("kontrol");
  expect(mockKurulum.control).toBe(1);
});
