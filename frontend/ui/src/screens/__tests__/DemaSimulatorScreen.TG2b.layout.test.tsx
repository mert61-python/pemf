// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 62, 150) — Simülasyon ekranının düzeni:
 *  - Simülasyon sayfası dar içerikte tek sütundur → çerçeve daha yüksek; geniş içerikte pencereyle büyür (geç gelen genişlikte yeniden hesaplanır).
 *  - Uygulama kendi başlık kartını ÇİZMEZ (sayfanın kendi başlığı var).
 */
let mockSize: "sahteTelefon" | "sahteMasaustu" = "sahteTelefon";
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock")[mockSize](),
}));
const mockViews: Record<string, () => void>[] = [];
jest.mock("react-native-webview", () => ({ WebView: (p: Record<string, () => void>) => { mockViews.push(p); return null; } }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { Dimensions, Platform, StyleSheet } from "react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";

it.each([["web", 0], ["android", 120]] as const)("çerçeve (%s): dar içerikte tek sütun boyu, içerik genişleyince alçalır, yüksek pencerede büyür; boyunu bildirmeyen 2.4.4 sayfasına telefonda %i px pay", (os, room) => {
  const oldOS = Platform.OS;
  (Platform as { OS: string }).OS = os;
  mockSize = "sahteTelefon";
  const old = Dimensions.get("window");
  const resize = (height: number) => act(() => Dimensions.set({ window: { width: 1280, height, scale: 1, fontScale: 1 } }));
  resize(600);
  const u = render(<DemaSimulatorScreen />);
  const height = () => StyleSheet.flatten(u.getByTestId("simulasyon-cerceve").props.style).height;
  expect(height()).toBe(940 + room);
  mockSize = "sahteMasaustu";
  u.rerender(<DemaSimulatorScreen />);
  expect(height()).toBe(520 + room);
  resize(1000);
  expect(height()).toBe(780 + room);
  act(() => Dimensions.set({ window: old }));
  (Platform as { OS: string }).OS = oldOS;
});

it("sayfa yüklenince uygulama üstüne başlık, etiket ya da düğme çizmez", () => {
  const u = render(<DemaSimulatorScreen />);
  act(() => mockViews.at(-1)!.onLoadEnd());
  expect(u.queryAllByText(/.+/)).toHaveLength(0);
  expect(u.queryAllByRole("button")).toHaveLength(0);
});
