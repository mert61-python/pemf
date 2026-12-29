// Author: mertaygn, cglrgrkn
/**
 * BG25 (GK2 V13 / V35, telefon) — seçim çubuğundaki "Seçili Hastaları Sil (60)" düğmesi ekranın sağından taşıyordu: düğme satırı `flexWrap`
 * taşıyor ama küçülemediği için kabından geniş kalıyor, hiç sarmıyordu; etiket de tek satıra kilitliydi.
 * SÖZLEŞME: satır kabına sığar (küçülür, sarar), etiket sarar; sayı ve silme davranışı AYNEN. Ekrandaki görünüm: `goruntu/` (390 px).
 */
import React from "react";
import { ActivityIndicator, StyleSheet } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";

import { SelectBar } from "@/components/ui/SelectBar";
import { colors } from "@/theme/tokens";

const ciz = (seciliSayi: number, onSil = jest.fn(), siliniyor = false) => render(
  <SelectBar testID="s" seciliSayi={seciliSayi} hepsiSecili={false} siliniyor={siliniyor} silEtiketi="Seçili Hastaları Sil"
    onTumunuSec={jest.fn()} onTemizle={jest.fn()} onVazgec={jest.fn()} onSil={onSil} />,
);
const stil = (d: { props: { style?: unknown } }) => (StyleSheet.flatten(d.props.style as never) ?? {}) as Record<string, unknown>;

it("KRİTİK: düğme satırı kabına sığar ve sarar; silme etiketi tek satıra kilitli DEĞİL", () => {
  const onSil = jest.fn();
  const u = ciz(60, onSil);
  const yazi = u.getByText("Seçili Hastaları Sil (60)");
  expect(yazi.props.numberOfLines).toBe(3); // `Button`: sığmayan etiket alt satıra iner (jest'te yazı 2,0 kat)
  const satir = u.UNSAFE_root.findAll((n: { type: unknown; props: { style?: unknown } }) => typeof n.type === "string" && stil(n).flexWrap === "wrap" && stil(n).maxWidth === "100%");
  expect(satir).toHaveLength(1);
  expect(stil(satir[0])).toMatchObject({ flexDirection: "row", flexShrink: 1 });
  expect(stil(yazi)).toMatchObject({ flexShrink: 1 });
  const kap = u.UNSAFE_root.findAll((n: { type: unknown; props: { style?: unknown; accessibilityRole?: string } }) => typeof n.type === "string" && n.props.accessibilityRole !== "button" && stil(n).maxWidth === "100%" && stil(n).flexWrap === undefined);
  expect(kap.map((n: { props: { style?: unknown } }) => stil(n).flexShrink)).toEqual([1]); // düğmenin kabı da küçülür
  fireEvent.press(u.getByTestId("s-sil"));
  expect(onSil).toHaveBeenCalledTimes(1);
});

it("TG2a: hiçbir kayıt seçili değilken silme düğmesinin yazısı soluk değil, okunur gridir; seçilince silme kırmızısı", () => {
  const renk = (n: number, ad: string) => { const u = ciz(n); const c = stil(u.getByText(ad)).color; u.unmount(); return c; };
  expect([renk(0, "Seçili Hastaları Sil"), renk(1, "Seçili Hastaları Sil (1)")]).toEqual([colors.textSecondary, colors.dangerText]);
});
it("TG2a: silinirken bekleme işareti görünür; düğme basılmaz", () => {
  const onSil = jest.fn();
  const u = ciz(2, onSil, true);
  expect(u.UNSAFE_getByType(ActivityIndicator).props.color).toBe(colors.dangerText);
  fireEvent.press(u.getByTestId("s-sil"));
  expect(onSil).not.toHaveBeenCalled();
});
