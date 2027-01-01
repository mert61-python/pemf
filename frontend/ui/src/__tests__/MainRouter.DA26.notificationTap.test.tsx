// Author: mertaygn, cglrgrkn
/**
 * DA-26 (INC-D-82 K-d62) — `PemfApp.MainRouter` BAĞI: telefon bildirimine dokunuş GERÇEK yönlendiricide ilgili ekranı açar; o ekran ZATEN açıksa
 * yeniden kurulur (sekme isteği yalnız kurulurken okunur). Seans ekranı açıkken yeniden KURULMAZ — süren seansın kartı yerinde kalır.
 * GERÇEK: AuthGate, MainRouter, AppNavProvider, useNoticeTap, dokunmaDinle. Sahte: telefonun bildirim modülü, kabuk, ekranlar.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

const mockKurulum: Record<string, number> = {};
const mockBasisla: Record<string, boolean> = {}; // ekran kurulurken: bir basışla mı açıldı (BG92, `screenJustChanged`)
let mockDokun: (yanit: unknown) => void;
function mockSahteEkran(ad: string) {
  return () => {
    const R = require("react");
    const { Text: T } = require("react-native");
    R.useEffect(() => {
      mockKurulum[ad] = (mockKurulum[ad] ?? 0) + 1;
      mockBasisla[ad] = require("@/hooks/useTapGuard").screenJustChanged();
    }, []);
    return R.createElement(T, { testID: `ekran-${ad}` }, ad);
  };
}
jest.mock("@/services/noticeBridge", () => ({
  ...jest.requireActual("@/services/noticeBridge"),
  dokunmaDinle: (fn: (h: string) => void) => {
    const mod = {
      addNotificationResponseReceivedListener: (g: (y: unknown) => void) => { mockDokun = g; return { remove: () => undefined }; },
      getLastNotificationResponse: () => null,
    };
    return jest.requireActual("@/services/noticeBridge").dokunmaDinle(fn, mod);
  },
}));
const mockAuth = { session: { email: "a@klinik.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth, AuthProvider: ({ children }: any) => children }));
let mockSeans: object = { isActive: false };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", activeTreatment: mockSeans, coils: [] }, wsConnected: true, haveRealData: true }),
  LiveDataProvider: ({ children }: any) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: any) => children }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => null, OperatorProvider: ({ children }: any) => children }));
jest.mock("@/components/ui/AppShell", () => ({ AppShell: ({ children }: any) => children }));
jest.mock("@/screens/DashboardScreen", () => ({ DashboardScreen: mockSahteEkran("dashboard") }));
jest.mock("@/screens/HistoryScreen", () => ({ HistoryScreen: mockSahteEkran("gecmis") }));
jest.mock("@/lazyScreens", () => {
  const asil = jest.requireActual("@/lazyScreens").tembelEkranlar;
  return { tembelEkranlar: { ...asil, ControlScreen: () => Promise.resolve({ default: mockSahteEkran("control") }) } };
});
jest.mock("@/screens/WelcomeScreen", () => {
  const R = require("react");
  const { Text: T } = require("react-native");
  const { useUserMode } = require("@/context/UserModeContext");
  return {
    WelcomeScreen: () => {
      const { setUserMode } = useUserMode();
      return R.createElement(R.Fragment, null,
        R.createElement(T, { onPress: () => setUserMode("veterinarian") }, "Veteriner seç"),
        R.createElement(T, { onPress: () => setUserMode("pet_owner") }, "Ev sahibi seç"));
    },
  };
});
jest.mock("@/screens/AuthScreen", () => ({ AuthScreen: () => null }));

import { AuthGate } from "@/PemfApp";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { SETTLE_MS } from "@/hooks/useSessionEndNotice";

beforeEach(() => {
  for (const izler of [mockKurulum, mockBasisla]) for (const ad of Object.keys(izler)) delete izler[ad];
  mockSeans = { isActive: false };
});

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

it.each([["Veteriner seç", true], ["Ev sahibi seç", false]] as const)("BG14: seans biterken hangi ekran açık olursa olsun ileti görünür — %s: %s", async (dugme, gorunur) => {
  const agac = () => <ToastProvider><AuthGate /></ToastProvider>;
  const u = render(agac());
  fireEvent.press(u.getByText(dugme));
  mockSeans = { isActive: true, durationSec: 600, elapsedSec: 598 };
  await act(async () => u.rerender(agac()));
  if (gorunur) await dokun("gecmis");
  mockSeans = { isActive: false };
  await act(async () => u.rerender(agac()));
  await act(async () => { await new Promise((r) => setTimeout(r, SETTLE_MS + 50)); });
  expect(u.queryByText("Seans tamamlandı.") !== null).toBe(gorunur);
});

it("KRİTİK BG92: ekran değiştiren her basış işaretlenir (Kontrol'ün Başlat koruması buna bakar); açılış ekranı basış sayılmaz", async () => {
  const u = render(<ToastProvider><AuthGate /></ToastProvider>);
  fireEvent.press(u.getByText("Veteriner seç"));
  await act(async () => {});
  expect(mockBasisla.dashboard).toBe(false);
  await dokun("kontrol");
  expect(mockBasisla.control).toBe(true);
});
