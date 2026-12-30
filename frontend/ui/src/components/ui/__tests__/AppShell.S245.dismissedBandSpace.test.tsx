// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 — güncelleme ve sürüm farkı şeridinin ✕'i sayfayı kaydırıyordu: altındaki Başlat ya da ACİL DURDUR parmağın altına geliyordu. Şeridin
 * kapladığı yer (üst boşluğuyla) boş kalır; başka sayfaya geçilince kalkar, çünkü kabuğun şeridi her sayfada durur.
 * GERÇEK: AppShell, iki şerit, `useHeldSpace`, erteleme bayrağı. SAHTE: sürüm sorgusu, canlı veri.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/mobileUpdate", () => ({ ...jest.requireActual("@/services/mobileUpdate"), guncellemeVarMi: jest.fn() }));
let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot, wsConnected: true, haveRealData: true, connectionQuality: "live", unreadCount: 0, reconnect: jest.fn() }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "i18next";

import { AppShell } from "@/components/ui/AppShell";
import { guncellemeVarMi, guncellemeyiAtla, _atlamayiSifirla } from "@/services/mobileUpdate";
import type { RouteKey } from "@/types/domain";

const T = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const RELEASE = { version: "9.9.9", versionCode: 9999, url: "https://github.com/o/r/releases/download/t/a.apk", sha256: "b".repeat(64), size: 1000 };
const IDLE = { coils: [], stm: "online", activeTreatment: { isActive: false } };
const shell = (route: RouteKey) => <AppShell activeRoute={route} onRouteChange={jest.fn()}><Text>içerik</Text></AppShell>;
const os = Platform.OS;

beforeEach(async () => {
  await AsyncStorage.clear();
  _atlamayiSifirla();
  mockSnapshot = IDLE;
  (Platform as { OS: string }).OS = "android";
  (guncellemeVarMi as jest.Mock).mockResolvedValue({ varMi: true, surum: RELEASE });
});
afterEach(() => { (Platform as { OS: string }).OS = os; });

it.each([
  ["güncelleme", false, "guncelleme.hazir", { version: "9.9.9" }, "guncelleme.bildirimiKapat"],
  ["sürüm farkı", true, "bant.surumFarki.aciklama", undefined, "bant.surumFarki.kapatEtiketi"],
] as const)("KRİTİK: %s şeridi ✕ ile kapanınca kapladığı yer boş kalır, seans başlasa da kaymaz; sayfa değişince kalkar ve geri gelmez", async (_name, postponed, text, values, close) => {
  if (postponed) guncellemeyiAtla(RELEASE.versionCode);
  const u = render(shell("control"));
  await act(async () => undefined);
  const line = u.getByText(T(text, values));
  fireEvent(line, "layout", { nativeEvent: { layout: { height: 88 } } });
  expect(u.queryByTestId("held-space")).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText(T(close))); });
  expect(u.queryByText(T(text, values))).toBeNull();
  expect(u.getByTestId("held-space").props.style).toEqual({ height: 88 });
  mockSnapshot = { ...IDLE, coils: [{ id: 1, running: true }], activeTreatment: { isActive: true, durationSec: 600, elapsedSec: 1 } };
  u.rerender(shell("control"));
  expect(u.getByTestId("held-space")).toBeTruthy();
  u.rerender(shell("patients"));
  expect(u.queryByTestId("held-space")).toBeNull();
  u.rerender(shell("control"));
  expect(u.queryByTestId("held-space")).toBeNull();
});

it("ölçülen yükseklik şeridin üst boşluğunu da içerir (kap, dış boşluk değil iç boşluk kullanır)", async () => {
  const u = render(shell("control"));
  await act(async () => undefined);
  let box = u.getByTestId("guncelleme-bandi").parent;
  while (box && !box.props.onLayout) box = box.parent;
  const style = StyleSheet.flatten(box?.props.style) as { paddingTop?: number; marginTop?: number };
  expect([Number(style.paddingTop) > 0, style.marginTop]).toEqual([true, undefined]);
});
