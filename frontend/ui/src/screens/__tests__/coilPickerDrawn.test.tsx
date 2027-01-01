// Author: mertaygn, cglrgrkn
/**
 * Bobin seçicinin ÇİZİLEN kutuları (`CoilPicker`): dokunma alanları binişmez, seçili kutu yalnız renkle anlatılmaz. Sözleşmenin gerekçesi ve
 * ölçek belirteçleri: `coilPickerTouch.test.tsx`.
 * ⚠️ MUTASYON: kutuya hitSlop 8 ya da genişlik 34 verilirse KIRILIR.
 */
import { render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { CoilPicker } from "@/components/ui/CoilPicker";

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
