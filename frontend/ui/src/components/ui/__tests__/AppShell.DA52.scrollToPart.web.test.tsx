/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * DA-52 — on a phone the Settings section list stands above the section; choosing a section must bring the section into view.
 * REAL: AppShell's scroll area, ScrollToContext, SettingsScreen, react-native-web. FAKE: element boxes (jsdom has no layout), live data, network.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockWide = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockWide ? m.sahteMasaustu() : m.sahteTelefon();
  },
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true, snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } } }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "dr@klinik.com" } }) }));
let mockRequested: string | null = null;
jest.mock("@/context/AppNavContext", () => ({
  ...jest.requireActual("@/context/AppNavContext"),
  useAppNav: () => ({ navigateTo: mockNavigate, ayarBolumuIste: jest.fn(), ayarBolumuIstegiOku: () => mockRequested }),
}));
const mockNavigate = jest.fn();
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "2.4.4" } } }));

import React, { act } from "react";
import { AppShell } from "@/components/ui/AppShell";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { scrollAreaTo, useScrollTo } from "@/context/ScrollToContext";
import { spacing } from "@/theme/tokens";
import { Sahne } from "../../../context/__tests__/operatorAparati";

let s: Sahne;
let boxes: jest.SpyInstance;
const scrolls: { top: number; behavior?: string }[] = [];
/** Section starts 700 px below the top of the content; the area is already scrolled by 120 px. */
const SECTION = 700, SCROLLED = 120;

beforeEach(() => {
  mockWide = false;
  mockRequested = null;
  scrolls.length = 0;
  mockNavigate.mockClear();
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) }));
  boxes = jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const section = (this.getAttribute("data-testid") ?? "").startsWith("ayar-bolumu-");
    const top = 60 - SCROLLED + (section ? SECTION : 0);
    return { x: 0, y: top, left: 0, top, right: 360, bottom: top + 400, width: 360, height: 400, toJSON: () => ({}) } as DOMRect;
  });
  (Element.prototype as unknown as { scroll: unknown }).scroll = (to: { top: number; behavior?: string }) => { scrolls.push(to); };
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  boxes.mockRestore();
  delete (Element.prototype as unknown as { scroll?: unknown }).scroll;
});

const open = async () => {
  await s.ciz(<AppShell activeRoute="settings" onRouteChange={jest.fn()}><SettingsScreen /></AppShell>);
  await settle();
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const tops = () => scrolls.map((x) => x.top);

it("telefonda bölüme dokununca bölümün başı görünür alanın üstüne gelir; açılışta sayfa kendiliğinden kaymaz", async () => {
  await open();
  expect(tops()).toEqual([]);
  await s.testIdTikla("ayar-bolum-hakkinda");
  await settle();
  expect(tops()).toEqual([SECTION - spacing.md]);
  expect(document.querySelector('[data-testid="ayar-bolumu-hakkinda"]')).not.toBeNull();
  // "←" ile listeye dönüp aynı bölüme yeniden dokunuş da götürür
  await s.testIdTikla("kabuk-geri");
  expect(document.querySelector('[data-testid="ayar-bolumu-hakkinda"]')).toBeNull();
  await s.testIdTikla("ayar-bolum-hakkinda");
  await settle();
  expect(tops()).toHaveLength(2);
});

it("bildirimden istenen bölüm de görünür alana gelir", async () => {
  mockRequested = "baglanti";
  await open();
  expect(tops()).toEqual([SECTION - spacing.md]);
});

it("KARŞIT: geniş ekranda sekmeler içeriğin hemen üstünde durur → kaydırma yok; 'Hayvanlarım' bir ekrana geçiştir → kaydırma yok", async () => {
  mockWide = true;
  await open();
  await s.testIdTikla("ayar-bolum-servis");
  await settle();
  expect(tops()).toEqual([]);
});

it("DA-59: Hakkında uygulamanın sürümünü yazar", async () => {
  mockRequested = "hakkinda";
  await open();
  expect(document.querySelector('[data-testid="uygulama-surumu"]')?.textContent).toBe("Uygulama sürümü: 2.4.4");
});

it("ölçülemeyen alan ya da hedefte hiçbir şey yapılmaz; hedef en üstteyse eksi değere kaydırılmaz; kabuk dışında çağrı zararsız", async () => {
  const scrollTo = jest.fn();
  const at = (y: number) => ({ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, y, 1, 1) });
  scrollAreaTo(null, at(5), 0);
  scrollAreaTo({ scrollTo }, at(5), 0);
  scrollAreaTo({ scrollTo, getInnerViewRef: () => null }, at(5), 0);
  scrollAreaTo({ scrollTo, getInnerViewRef: () => at(0) }, null, 0);
  scrollAreaTo({ getInnerViewRef: () => at(0) }, at(5), 0);
  expect(scrollTo).not.toHaveBeenCalled();
  scrollAreaTo({ scrollTo, getInnerViewRef: () => at(0) }, at(5), 12);
  expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  function Outside() { useScrollTo()(null); return null; }
  await s.ciz(<Outside />);
});
