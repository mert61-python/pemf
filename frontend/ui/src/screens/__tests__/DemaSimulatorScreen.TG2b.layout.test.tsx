// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 62, 150) — Simülasyon ekranının düzeni:
 *  - Simülasyon sayfası dar içerikte tek sütundur → çerçeve daha yüksek; geniş içerikte pencereyle büyür (geç gelen genişlikte yeniden hesaplanır).
 *  - DEMA'da uygulama kendi başlık kartını ÇİZMEZ (sayfanın kendi başlığı ve yenile düğmesi var).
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
import { Dimensions, StyleSheet } from "react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";

it("çerçeve: dar içerikte tek sütun boyu, içerik genişleyince alçalır, yüksek pencerede büyür", () => {
  const old = Dimensions.get("window");
  const resize = (height: number) => act(() => Dimensions.set({ window: { width: 1280, height, scale: 1, fontScale: 1 } }));
  resize(600);
  const u = render(<DemaSimulatorScreen />);
  const height = () => StyleSheet.flatten(u.getByTestId("simulasyon-cerceve").props.style).height;
  expect(height()).toBe(940);
  mockSize = "sahteMasaustu";
  u.rerender(<DemaSimulatorScreen />);
  expect(height()).toBe(520);
  resize(1000);
  expect(height()).toBe(780);
  act(() => Dimensions.set({ window: old }));
});

it("sayfa yüklenince uygulama üstüne başlık, etiket ya da düğme çizmez", () => {
  const u = render(<DemaSimulatorScreen />);
  act(() => mockViews.at(-1)!.onLoadEnd());
  expect(u.queryAllByText(/.+/)).toHaveLength(0);
  expect(u.queryAllByRole("button")).toHaveLength(0);
});
