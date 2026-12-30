/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * H4-B.1 — bobinler çalışırken sayfa yenilenince Açılış / Giriş / Karşılama gelir; bu ekranlarda kabuk (ve BG99 geri tuşu koruması) yoktu,
 * geri tuşu sormadan siteden çıkarıyordu: ACİL DURDUR ekrandan kalkıyor, bobinler sürüyordu.
 * GERÇEK: AuthGate, MainRouter, UserModeProvider, useBackKey, useTeardownGuard, tarayıcı geçmişi (jsdom), onay penceresi. Sahte: ekranların
 * kendisi, canlı veri, oturum, ağ.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockAuth: unknown;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth, AuthProvider: ({ children }: { children: unknown }) => children }));
const idle = { stm: "online", coils: [] as unknown[], activeTreatment: { isActive: false } };
const running = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };
let mockSnapshot: unknown = idle;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot, connectionQuality: "live" }),
  LiveDataProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/context/OperatorContext", () => ({ OperatorProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/components/ui/AppShell", () => ({ AppShell: () => "kabuk" }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => "acil-durdur" }));
jest.mock("@/screens/DashboardScreen", () => ({ DashboardScreen: () => null }));
jest.mock("@/screens/HistoryScreen", () => ({ HistoryScreen: () => null }));
let mockWindow: (() => void) | null = null;
jest.mock("@/screens/AuthScreen", () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const R = require("react");
  const { Modal } = require("react-native");
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { AuthScreen: () => R.createElement(R.Fragment, null, "giris-ekrani", mockWindow && R.createElement(Modal, { visible: true, transparent: true, onRequestClose: mockWindow }, "pencere")) };
});
jest.mock("@/screens/WelcomeScreen", () => ({ WelcomeScreen: () => "karsilama-ekrani" }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
const mockStop = jest.fn(async () => true);
jest.mock("@/services/exitStop", () => ({ stopForExit: () => mockStop() }));
let mockOwnScreen = false;
jest.mock("@/services/backendPlace", () => ({ ...jest.requireActual("@/services/backendPlace"), backendBuMakinede: () => mockOwnScreen }));

import { act } from "react";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { AuthGate } from "@/PemfApp";
import { Sahne } from "../context/__tests__/operatorRig";

const base = { session: null, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
const session = { email: "a@x.com" };
const SCREENS: [string, unknown, string][] = [
  ["açılış beklemesi", { ...base, loading: true }, "acil-durdur"],
  ["Giriş", base, "giris-ekrani"],
  ["Hesap ekle", { ...base, session, hesapEkleniyor: true }, "giris-ekrani"],
  ["Karşılama", { ...base, session }, "karsilama-ekrani"],
];

let s: Sahne;
let go: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  mockSnapshot = idle;
  mockOwnScreen = false;
  mockWindow = null;
  mockStop.mockClear();
  window.history.pushState({ id: "onceki-site" }, "");
  window.history.pushState({ id: "uygulama" }, "");
  go = jest.spyOn(window.history, "go").mockImplementation(() => undefined);
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  go.mockRestore();
  jest.useRealTimers();
});

const draw = (auth: unknown, snapshot: unknown) => {
  mockAuth = auth;
  mockSnapshot = snapshot;
  return s.ciz(<ApprovalDialogProvider key="p"><AuthGate /></ApprovalDialogProvider>);
};
const back = async () => {
  await act(async () => { window.history.back(); jest.advanceTimersByTime(50); });
  await s.bosalt();
};
const guarded = () => window.history.state?.pemfBackGuard === true;
const dialog = () => document.querySelector('[data-testid="onay-penceresi"]')?.textContent ?? null;
/** Az önce açılan soru 400 ms yanıt almaz. */
const answer = async (id: string) => {
  await act(async () => { jest.advanceTimersByTime(400); });
  await s.testIdTikla(id);
};
const unloadAsked = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe.each(SCREENS)("H4-B.1 — %s ekranında geri tuşu", (_ad, auth, visibleText) => {
  it("KRİTİK: bobinler çalışırken sayfa açık kalır ve sorulur; İptal'de seans sürer, çıkılmaz", async () => {
    await draw(auth, running);
    expect(document.body.textContent).toContain(visibleText); // aparat: doğru ekran
    expect(unloadAsked()).toBe(true);
    const router = jest.fn();
    window.addEventListener("popstate", router);
    await back();
    window.removeEventListener("popstate", router);
    expect(router).not.toHaveBeenCalled(); // yönlendirici bunu sayfa değişimi sanmaz
    expect(guarded()).toBe(true);
    expect(dialog()).toBe("Seans sürüyor");
    await answer("onay-penceresi-vazgec");
    expect(mockStop).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("KRİTİK (geç gelen veri): bobinlerin çalıştığı ekran açıldıktan sonra öğrenilirse de sorulur", async () => {
    await draw(auth, idle);
    await draw(auth, running);
    expect(unloadAsked()).toBe(true);
    await back();
    expect(guarded()).toBe(true);
    expect(dialog()).toBe("Seans sürüyor");
  });

  it("KARŞIT: boşta geri tuşu tarayıcınındır — kayıt eklenmez, soru çıkmaz, yönlendirici olayı görür", async () => {
    await draw(auth, idle);
    expect(guarded()).toBe(false);
    expect(unloadAsked()).toBe(false);
    const router = jest.fn();
    window.addEventListener("popstate", router);
    await back();
    window.removeEventListener("popstate", router);
    expect(router).toHaveBeenCalledTimes(1);
    expect(window.history.state).toEqual({ id: "onceki-site" });
    expect(dialog()).toBeNull();
  });
});

it("KRİTİK: onaylanınca bobinler ÖNCE durur, sonra siteden çıkılır; tarayıcı ikinci kez sormaz", async () => {
  await draw(base, running);
  await back();
  let stoppedFirst = false;
  go.mockImplementation(() => { stoppedFirst = mockStop.mock.calls.length === 1; });
  await answer("onay-penceresi-onay");
  expect(go).toHaveBeenCalledWith(-2);
  expect(stoppedFirst).toBe(true);
  expect(unloadAsked()).toBe(false);
});

it("KRİTİK (yenilenmiş sayfa): geçmişte uygulamanın eski kaydı kalmışsa o da geçilir, siteden çıkılır; geride sayfa yoksa geri tuşu serbesttir", async () => {
  window.history.pushState({ id: "uygulama" }, "");
  go.mockRestore();
  await draw(base, running);
  await back();
  await answer("onay-penceresi-onay");
  await draw(base, idle);
  for (let i = 0; i < 6; i++) await act(async () => { jest.advanceTimersByTime(20); });
  expect(window.history.state?.id).not.toBe("uygulama");
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(guarded()).toBe(false);
});

it("çıkılamadıysa ve bobinler hâlâ çalışıyor görünüyorsa koruma geri gelir", async () => {
  await draw(base, running);
  await back();
  await answer("onay-penceresi-onay");
  window.history.replaceState({ id: "uygulama" }, ""); // geride sayfa yoktu, bekçi kaydı tükendi
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(guarded()).toBe(true);
  expect(unloadAsked()).toBe(true);
});

it("bobinler durduktan sonra soru çıkmaz", async () => {
  await draw(base, running);
  await draw(base, idle);
  await back();
  expect(dialog()).toBeNull();
  expect(unloadAsked()).toBe(false);
});

it("açık pencere varken geri yalnız onu kapatır; ikinci geri sorar", async () => {
  const close = jest.fn(() => { mockWindow = null; });
  mockWindow = close;
  await draw(base, running);
  await back();
  expect(close).toHaveBeenCalledTimes(1);
  expect(dialog()).toBeNull();
  expect(guarded()).toBe(true);
  await draw(base, { ...running });
  await back();
  expect(dialog()).toBe("Seans sürüyor");
});

it("cihazın kendi ekranında kapatma sorulmaz (kapanışta bobinleri başlatıcı durdurur)", async () => {
  mockOwnScreen = true;
  await draw(base, running);
  expect(unloadAsked()).toBe(false);
});
