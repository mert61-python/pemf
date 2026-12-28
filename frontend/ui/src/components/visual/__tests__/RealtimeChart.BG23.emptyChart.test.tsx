// Author: mertaygn, cglrgrkn
/**
 * BG23 — the empty chart said only "Veri bekleniyor..." in a dark grey that was barely readable on the chart's own background.
 * Now the text uses the normal secondary colour and a second line says when the chart fills. Both platforms show real text (TG2b): it wraps in a
 * narrow panel and a screen reader can read it, which text painted on the web canvas could not.
 */
import React from "react";
import { Platform, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { colors } from "@/theme/tokens";

const HINT = "Bobinler çalışınca grafik dolar.";
const WAITING = "Sensör verisi bekleniyor…";
const NO_HISTORY = {};
const COIL_1 = new Set([1]);
const chart = (hint?: string) => <RealtimeChart history={NO_HISTORY} visibleCoils={COIL_1} field="magneticMt" name={String} width={300} height={200} emptyHint={hint} />;

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

it.each(["android", "web"])("%s: okunur renkte iki ayrı satır; ipucu verilmezse yalnız ilk satır; sonradan verilen ipucu da yazar (geç gelen veri)", (os) => {
  jest.replaceProperty(Platform, "OS", os as typeof Platform.OS);
  const u = render(chart(HINT));
  for (const text of [WAITING, HINT]) {
    const color = StyleSheet.flatten(u.getByText(text).props.style).color as string;
    expect(contrast(color, colors.surface)).toBeGreaterThanOrEqual(4.5);
  }
  u.rerender(chart());
  expect(u.getByText(WAITING)).toBeTruthy();
  expect(u.queryAllByText(HINT)).toHaveLength(0);
  u.rerender(chart(HINT));
  expect(u.getAllByText(HINT)).toHaveLength(1);
});
