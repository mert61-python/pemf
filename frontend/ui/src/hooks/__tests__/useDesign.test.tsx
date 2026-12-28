// Author: mertaygn, cglrgrkn
/**
 * TG2a — ölçüler CANLI: pencere boyu, telefonun yönü ya da profil değişince yeniden seçilir (RESPONSIVE.md kök neden 3: `rs()` / `rf()`
 * açılışta bir kez hesaplanıyordu). Profil ölçüyü `UserModeProvider` üzerinden, sağlayıcı eklemeden değiştirir.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
jest.mock("@/services/apiClient", () => ({ setProfilBasligi: jest.fn() }));

import React from "react";
import { act, renderHook } from "@testing-library/react-native";
import { UserModeProvider, useUserMode } from "@/context/UserModeContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const };
const phone = { width: 384, height: 823, shellKind: "bottom" as const };
beforeEach(() => { mockWindow.now = desktop; });

it("KRİTİK: pencere değişince ölçü AYNI anda değişir (bilgisayar → telefon → yan çevrik telefon → geniş ekran)", () => {
  const h = renderHook(() => useDesign());
  const body = (w: Partial<Responsive>) => { mockWindow.now = w; h.rerender({}); return h.result.current.type.body; };
  expect(h.result.current.type.body).toBe(15);
  expect(body(phone)).toBe(16);
  expect(body({ width: 823, height: 384, shellKind: "rail" })).toBe(16);
  expect(body({ width: 2560, height: 1440, shellKind: "sidebar" })).toBe(20);
  expect(body({ width: 2199, height: 1200, shellKind: "sidebar" })).toBe(15);
  expect(body({ width: 2200, height: 1200, shellKind: "sidebar" })).toBe(20);
});

it("KRİTİK: evcil hayvan sahibi seçilince yazı büyür, başka profile geçince döner", () => {
  const h = renderHook(() => ({ d: useDesign(), m: useUserMode() }), { wrapper: UserModeProvider });
  expect(h.result.current.d.type.body).toBe(15);
  act(() => h.result.current.m.setUserMode("pet_owner"));
  expect(h.result.current.d.type.body).toBe(17);
  act(() => h.result.current.m.setUserMode("researcher"));
  expect(h.result.current.d.type.body).toBe(15);
});

it("stil fabrikası birleşim başına BİR kez koşar; her fabrika kendi stilini alır", () => {
  const factory = jest.fn((d: Design) => ({ size: d.type.body }));
  const other = (d: Design) => ({ size: d.type.small });
  const h = renderHook(() => [useDesignStyles(factory), useDesignStyles(other)]);
  const first = h.result.current[0];
  h.rerender({});
  expect(h.result.current[0]).toBe(first);
  mockWindow.now = phone; h.rerender({});
  expect(h.result.current.map((s) => s.size)).toEqual([16, 14]);
  mockWindow.now = desktop; h.rerender({});
  expect(h.result.current[0]).toBe(first);
  expect(factory).toHaveBeenCalledTimes(2);
});
