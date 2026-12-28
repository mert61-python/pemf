// Author: mertaygn, cglrgrkn
/** TG2e (tasarım s. 5, 35) — seans sonucunun rozeti: tamamlandı yeşil, elle durdurulan ve iptal sade, yarıda kalan sarı, acil durdurma ve hata kırmızı. */
import React from "react";
import { StyleSheet } from "react-native";
import { render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { Check, Square, X } from "lucide-react-native";
import { SessionStatusBadge } from "@/components/domain/SessionStatusBadge";
import { colors } from "@/theme/tokens";

const back = () => StyleSheet.flatten(screen.getByTestId("b").props.style).backgroundColor;

it.each([
  ["completed", colors.goodSoft], ["stopped", colors.surfaceSelected], ["cancelled", colors.surfaceSelected], ["interrupted", colors.warnSoft],
  ["emergency_stopped", colors.dangerSoft], ["hardware_rejected", colors.dangerSoft], ["active", colors.surfaceSelected],
])("KRİTİK: %s", (session_status, color) => {
  render(<SessionStatusBadge session={{ session_status }} testID="b" />);
  expect(back()).toBe(color);
  expect(screen.getByText(i18n.t(`seans.durum.${session_status}` as never) as unknown as string)).toBeTruthy();
});

it("simge duruma göre; telefonda çizilmez; bilinmeyen durum iyi ya da kötü gösterilmez", () => {
  const u = render(<SessionStatusBadge session={{ session_status: " Stopped " }} testID="b" />);
  expect([u.UNSAFE_queryAllByType(Square).length, u.UNSAFE_queryAllByType(X).length]).toEqual([1, 0]);
  u.rerender(<SessionStatusBadge session={{ session_status: "completed" }} icon={false} testID="b" />);
  expect(u.UNSAFE_queryAllByType(Check)).toHaveLength(0);
  u.rerender(<SessionStatusBadge session={{}} testID="b" />);
  expect(back()).toBe(colors.surfaceSelected);
});
