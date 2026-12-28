// Author: mertaygn, cglrgrkn
/**
 * İlk açılış satırları (tasarım s. 10, 79, 113, 146) — GERÇEK `MainRouter` + `RecoveryCodeBanner` + `useKeyboard`: satırlar yalnız profilin
 * AÇILIŞ ekranında; yedek anahtarı satırı açılış ekranında HER PROFİLDE vardır (INC-A-3, Y562 karar 7 a) ve kaydırmayla gider (UX-096).
 */
let mockMode = "veterinarian";
let mockLocal = true;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com", profile: { full_name: "Ada Demir" } }, loading: false }) }));
jest.mock("@/context/UserModeContext", () => ({ UserModeProvider: ({ children }: { children: unknown }) => children, useUserMode: () => ({ userMode: mockMode }) }));
jest.mock("@/context/OperatorContext", () => ({ OperatorProvider: ({ children }: { children: unknown }) => children, useOperatorOptional: () => null }));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { activeTreatment: { isActive: false }, coils: [] }, wsConnected: true }),
}));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockLocal }));
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiGet: jest.fn(async (path: string, fallback: unknown) => (path === "/system/recovery-status" ? { warn: true } : fallback)),
}));
let mockGo: (route: string) => void = () => {};
jest.mock("@/components/ui/AppShell", () => ({
  AppShell: ({ children, onRouteChange }: { children: unknown; onRouteChange: (route: string) => void }) => {
    mockGo = onRouteChange;
    return children;
  },
}));
jest.mock("@/screens/DashboardScreen", () => ({ DashboardScreen: () => null }));
jest.mock("@/screens/GecmisScreen", () => ({ GecmisScreen: () => null }));
jest.mock("@/tembelEkranlar", () => {
  const load = async () => ({ default: () => null });
  return { tembelEkranlar: new Proxy({}, { get: () => load }) };
});

import React from "react";
import { Keyboard } from "react-native";
import { act, render } from "@testing-library/react-native";
import { AuthGate } from "@/PemfApp";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { varsayilanRota } from "@/config/access";
import type { UserMode } from "@/context/UserModeContext";

const open = async () => {
  const u = render(<ToastProvider><AuthGate /></ToastProvider>);
  await act(async () => {});
  await act(async () => {});
  return u;
};
/** Var / yok: düşen iddia ağacın tamamını yazdırmaya kalkmasın (jest işçisi belleği bitirip ölüyordu). */
const shown = (u: ReturnType<typeof render>, id: string) => u.queryByTestId(id) !== null;
const go = (route: string) => act(async () => mockGo(route));

beforeEach(() => {
  mockLocal = true;
  mockMode = "veterinarian";
});
afterEach(() => jest.restoreAllMocks());

describe.each([["cihazın kendi ekranı", true, "kurtarma-satiri"], ["telefon / LAN", false, "kurtarma-telefon-satiri"]])("%s", (_name, local, row) => {
  it.each(["veterinarian", "researcher", "pet_owner"])("KRİTİK INC-A-3: %s profilinin açılış ekranında yedek anahtarı satırı VAR; öteki ekranlarda YOK, dönünce geri gelir", async (mode) => {
    mockMode = mode;
    mockLocal = local;
    const u = await open();
    expect(shown(u, row)).toBe(true);
    for (const route of ["settings", "gecmis", "patients"]) {
      await go(route);
      expect([route, shown(u, row)]).toEqual([route, false]);
    }
    await go(varsayilanRota(mode as UserMode));
    expect(shown(u, row)).toBe(true);
  });
});

it("KRİTİK (s. 79): ad / klinik satırı da yalnız açılış ekranında", async () => {
  const u = await open();
  expect(shown(u, "ilk-giris")).toBe(true);
  await go("patients");
  expect(shown(u, "ilk-giris")).toBe(false);
  await go("dashboard");
  expect(shown(u, "ilk-giris")).toBe(true);
});

it("KRİTİK (UX-097): telefonda klavye açılınca yedek anahtarı satırı gizlenir, kapanınca geri gelir; ad / klinik satırı kalır", async () => {
  mockLocal = false;
  const events: Record<string, ((e?: unknown) => void)[]> = { keyboardDidShow: [], keyboardDidHide: [] };
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, run: (e?: unknown) => void) => {
    events[name.replace("Will", "Did")].push(run); // bildirim kutusu da dinler
    return { remove: () => undefined };
  }) as never);
  const u = await open();
  await act(async () => events.keyboardDidShow.forEach((run) => run({ endCoordinates: { height: 300 } })));
  expect([shown(u, "kurtarma-telefon-satiri"), shown(u, "ilk-giris")]).toEqual([false, true]);
  await act(async () => events.keyboardDidHide.forEach((run) => run()));
  expect(shown(u, "kurtarma-telefon-satiri")).toBe(true);
});
