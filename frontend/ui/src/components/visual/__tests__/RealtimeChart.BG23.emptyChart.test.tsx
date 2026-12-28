// Author: mertaygn, cglrgrkn
/**
 * BG23 — the empty chart said only "Veri bekleniyor..." in a dark grey that was barely readable on the chart's own background.
 * Now the text uses the normal secondary colour and a second line says when the chart fills. Both drawing paths: native (Text) and web (canvas).
 */
import React from "react";
import { Platform, StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { colors } from "@/theme/tokens";

const HINT = "Bobinler çalışınca grafik dolar.";
const WAITING = "Sensör verisi bekleniyor…";
// Aynı nesneler: yeniden çizimin nedeni yalnız ipucunun değişmesi olsun.
const NO_HISTORY = {};
const COIL_1 = new Set([1]);
const chart = (hint?: string) => <RealtimeChart history={NO_HISTORY} visibleCoils={COIL_1} width={300} height={200} emptyHint={hint} />;

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

it("telefon uygulaması: okunur renkte iki satır; ipucu verilmezse yalnız ilk satır", () => {
  const u = render(chart(HINT));
  for (const text of [WAITING, HINT]) {
    const color = StyleSheet.flatten(u.getByText(text).props.style).color as string;
    expect(contrast(color, "#0a0f1e")).toBeGreaterThanOrEqual(4.5);
  }
  u.rerender(chart());
  expect(u.getByText(WAITING)).toBeTruthy();
  expect(u.queryByText(HINT)).toBeNull();
});

describe("web (tuval)", () => {
  const os = Platform.OS;
  const g = global as unknown as Record<string, unknown>;
  const raf = g.requestAnimationFrame, caf = g.cancelAnimationFrame;
  beforeAll(() => {
    (Platform as { OS: string }).OS = "web";
    g.requestAnimationFrame = (cb: (t: number) => void) => { cb(0); return 1; };
    g.cancelAnimationFrame = () => undefined;
  });
  afterAll(() => { (Platform as { OS: string }).OS = os; g.requestAnimationFrame = raf; g.cancelAnimationFrame = caf; });

  function drawnTexts() {
    const texts: { text: string; y: number; color: string; maxWidth?: number }[] = [];
    const state: Record<string, unknown> = { fillStyle: "" };
    const ctx = new Proxy(state, {
      get: (h, name: string) => name === "fillText" ? (text: string, _x: number, y: number, maxWidth?: number) => texts.push({ text, y, color: String(h.fillStyle), maxWidth }) : name in h ? h[name] : () => undefined,
      set: (h, name: string, v) => { h[name] = v; return true; },
    });
    return { canvas: { width: 0, height: 0, style: {}, getContext: () => ctx }, texts };
  }

  it("iki satır üst üste binmez, okunur renkte; sonradan verilen ipucu yeniden çizilir (geç gelen veri)", async () => {
    const { canvas, texts } = drawnTexts();
    const u = render(chart(), { createNodeMock: (el: { type: unknown }) => (el.type === "canvas" ? canvas : null) } as never);
    await act(async () => {});
    const waiting = texts.filter((x) => x.text === WAITING);
    expect(waiting.length).toBeGreaterThan(0);
    expect(texts.some((x) => x.text === HINT)).toBe(false);
    expect(waiting[0].color).toBe(colors.textMuted);
    texts.length = 0;
    u.rerender(chart(HINT));
    await act(async () => {});
    const [first, second] = [texts.find((x) => x.text === WAITING)!, texts.find((x) => x.text === HINT)!];
    expect(second.y - first.y).toBeGreaterThanOrEqual(16);
    expect(second.color).toBe(colors.textMuted);
    for (const line of [first, second]) expect(line.maxWidth).toBeLessThan(300); // dar tuvalde taşmaz, sığdırılır
  });
});
