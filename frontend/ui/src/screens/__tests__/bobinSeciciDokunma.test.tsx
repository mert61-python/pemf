// Author: mertaygn, cglrgrkn
/**
 * BOBİN SEÇİCİ — DOKUNMA ALANLARI BİNİŞMEZ  [S3 adım 6 / ekranB-15, 2026-09-04 denetimi]
 * =====================================================================================
 * ⚠️ HASTA GÜVENLİĞİ İLGİLİ: seçici, seansa hangi bobinlerin gireceğini belirler. Kutular
 * `rs(40)` (320 px'te 34 px), ızgara boşluğu `spacing.xs` (4 px), hitSlop ise HER YÖNDE 8 px'ti.
 * RN hit-test'inde iki komşu kutunun genişletilmiş alanları çakışıyor ve aradaki boşluğa yapılan
 * dokunuş SAĞDAKİ kardeşe gidiyordu → operatör 3'e basıp 4'ü seçebiliyordu.
 *
 * SÖZLEŞME:
 *  1. Kutu ölçekten bağımsız en az 44 px (dar telefonda da).
 *  2. hitSlop ≤ ızgara boşluğu / 2 → genişletilmiş alanlar BİNİŞMEZ.
 *  3. Seçili durum yalnız renkle değil, çerçeve kalınlığıyla da anlatılır.
 *
 * Seçici artık `CoilPicker` (onaylı tasarım): sözleşme onun ÇİZİLEN kutularında ölçülür.
 * ⚠️ MUTASYON: `CoilPicker` kutusuna hitSlop 8 ya da genişlik 34 verilirse ilk vaka KIRILIR.
 */
import { render } from "@testing-library/react-native";
import { readFileSync } from "fs";
import { join } from "path";
import React from "react";
import { StyleSheet } from "react-native";
import { CoilPicker } from "@/components/ui/CoilPicker";
import { cihaziKur } from "@/theme/__tests__/olcek";

afterEach(() => {
  jest.resetModules();
  jest.dontMock("react-native");
});

/** Dar telefonda seçici düğmesinin stilini ve hitSlop'unu ölç. */
function olc(width = 320, height = 568) {
  cihaziKur({ width, height, os: "android" });
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { spacing, touch } = require("@/theme/tokens") as typeof import("@/theme/tokens");
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { spacing, touch };
}

/** Aşağıdaki vakalar modül kaydını sıfırlar → çizim ÖNCE ölçülür. */
describe("çizilen bobin seçici", () => {
  it("KRİTİK: dar telefonda da ≥ 44 px, basma alanı aralığın yarısını aşmaz; seçili kutunun çerçevesi kalın (renk körlüğü)", () => {
    const onToggle = jest.fn();
    for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
      const window = jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });
      const coils = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: false }));
      const u = render(<CoilPicker coils={coils} selected={new Set([3])} onToggle={onToggle} labelFor={(id) => `Bobin ${id}`} testID="secici" />);
      const style = (id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as Record<string, number>;
      const gap = style("secici").gap;
      expect(gap).toBeGreaterThanOrEqual(4);
      for (const { id } of coils) {
        const box = u.getByTestId(`secici-${id}`);
        const slop = (box.props.hitSlop ?? 0) as number | Record<string, number>;
        const reach = typeof slop === "number" ? slop : Math.max(...Object.values(slop));
        expect([style(`secici-${id}`).width >= 44, style(`secici-${id}`).minHeight >= 44, reach * 2 <= gap]).toEqual([true, true, true]);
        expect(style(`secici-${id}`).borderWidth).toBe(id === 3 ? 2 : 1);
      }
      u.unmount();
      window.mockRestore();
    }
  });
});

describe("bobin seçici dokunma alanı", () => {
  it("KRİTİK: kutu dar telefonda bile 44 px tabanının altına inmez", () => {
    const { touch } = olc();
    expect(touch.min).toBeGreaterThanOrEqual(44);
  });

  it("KRİTİK: hitSlop ızgara boşluğunun YARISINI aşmaz (komşu bobine dokunulmaz)", () => {
    const { spacing, touch } = olc();
    const slop = touch.slopFor(spacing.sm);
    expect(slop.left * 2).toBeLessThanOrEqual(spacing.sm);
    expect(slop.right * 2).toBeLessThanOrEqual(spacing.sm);
    expect(slop.left).toBeGreaterThan(0); // tampon tamamen kaybolmadı
  });

  it("tablette de kural bozulmaz (boşluk büyürken tampon da büyür)", () => {
    const { spacing, touch } = olc(768, 1024);
    const slop = touch.slopFor(spacing.sm);
    expect(slop.left * 2).toBeLessThanOrEqual(spacing.sm);
  });

  it("Seans ekranı bobinleri bu seçiciyle seçtirir", () => {
    const source = readFileSync(join(__dirname, "..", "ControlScreen.tsx"), "utf8");
    expect(source.match(/<CoilPicker\b/g)).toHaveLength(1);
  });
});
