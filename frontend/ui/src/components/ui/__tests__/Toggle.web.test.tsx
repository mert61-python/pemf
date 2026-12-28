/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** Tarayıcıda anahtar tasarımdaki gibi çizilir (s. 23); basılan ve okunan yine gerçek anahtardır, dokunma alanı 44 px. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { act } from "react";
import { Toggle } from "@/components/ui/Toggle";
import { colors } from "@/theme/tokens";
import { Sahne } from "../../../context/__tests__/operatorAparati";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(() => s.sok());

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const seen = (color: string) => color.match(/\d+/g)!.slice(0, 3).map(Number);
const input = () => document.querySelector('input[role="switch"]') as HTMLInputElement;
const box = () => document.querySelector('[data-testid="t"]')!.parentElement as HTMLElement;
const track = () => box().firstElementChild as HTMLElement;

it("basınca yeni değeri verir; açıkken iz sarı ve topuz sağda, kapalıyken yalnız çerçeve", async () => {
  const change = jest.fn();
  await s.ciz(<Toggle testID="t" value={false} onChange={change} label="Alan haritasını aç" />);
  expect([input().getAttribute("aria-label"), input().checked]).toEqual(["Alan haritasını aç", false]);
  expect(getComputedStyle(track()).alignItems).toBe("flex-start");
  await act(async () => { input().click(); });
  expect(change.mock.calls).toEqual([[true]]);
  await s.ciz(<Toggle testID="t" value onChange={change} label="Alan haritasını aç" />);
  expect(input().checked).toBe(true);
  expect([getComputedStyle(track()).alignItems, seen(getComputedStyle(track()).backgroundColor)]).toEqual(["flex-end", rgb(colors.accent)]);
  expect(parseInt(getComputedStyle(box()).height, 10)).toBeGreaterThanOrEqual(44);
});

it("klavyeyle üstüne gelince çerçevesi belirginleşir, ayrılınca eski hâline döner; kapalı anahtar soluk ve basılmaz", async () => {
  await s.ciz(<Toggle testID="t" value={false} onChange={() => {}} label="Bildirim" />);
  const border = () => seen(getComputedStyle(track()).borderTopColor);
  const calm = border();
  await act(async () => { input().focus(); });
  expect(border()).toEqual(rgb(colors.text));
  await act(async () => { input().blur(); });
  expect(calm).not.toEqual(rgb(colors.text));
  expect(border()).toEqual(calm);
  await s.ciz(<Toggle testID="t" value={false} onChange={() => {}} label="Bildirim" disabled />);
  expect([input().disabled, getComputedStyle(track()).opacity]).toEqual([true, "0.5"]);
});
