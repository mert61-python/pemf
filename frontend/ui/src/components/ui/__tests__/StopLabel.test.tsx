// Author: mertaygn, cglrgrkn
/** TG2b — ACİL DURDUR yazısının ortak içi: yazı kesilmez / kısaltılmaz (Y222), simge yazının satırını büyütmez. */
import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { CircleX } from "lucide-react-native";
import { StopLabel } from "@/components/ui/StopLabel";
import { colors } from "@/theme/tokens";

it("KRİTİK: yazı olduğu gibi, satır sınırı yok; simge yazının satır yüksekliğini geçmez, düğmenin yazı renginde", () => {
  const u = render(<StopLabel text="ACİL DURDUR" textStyle={{ fontSize: 20, color: colors.onStop }} />);
  const label = u.getByText("ACİL DURDUR");
  expect(label.props.numberOfLines).toBeUndefined();
  expect(StyleSheet.flatten(label.props.style)).toMatchObject({ fontSize: 20, color: colors.onStop, flexShrink: 1 });
  expect(JSON.stringify(u.toJSON())).toContain('"width":23'); // 20 × 1,15 < satır yüksekliği (≈ 24)
});

it("KRİTİK (Y871): satır yüksekliği seçili yazı tipinden gelmez: düğme hangi yazı tipi seçilirse seçilsin aynı boyda", () => {
  const lineOf = (style: object) => StyleSheet.flatten(render(<StopLabel text="ACİL DURDUR" textStyle={style} />).getByText("ACİL DURDUR").props.style).lineHeight;
  expect([15, 16, 20].map((fontSize) => lineOf({ fontSize }))).toEqual([19, 20, 24]);
});

it("KRİTİK (GB-4): dar düğmede ad tireden iki satıra bölünür, hiçbir sözcük düşmez; en dar telefonda simge çizilmez", () => {
  const text = (props: object) => render(<StopLabel text="ACİL DURDUR — TÜM BOBİNLER" textStyle={{ fontSize: 16 }} {...props} />);
  expect(text({ stacked: true }).getByText(/DURDUR/).props.children).toBe("ACİL DURDUR\nTÜM BOBİNLER");
  expect(text({}).getByText(/DURDUR/).props.children).toBe("ACİL DURDUR — TÜM BOBİNLER");
  expect(text({}).UNSAFE_queryAllByType(CircleX)).toHaveLength(1);
  expect(text({ bare: true }).UNSAFE_queryAllByType(CircleX)).toHaveLength(0);
});

it("boyu verilmeyen yazıda da simge çizilir; çağıranın satır sınırı geçer", () => {
  const u = render(<StopLabel text="DUR" textStyle={{}} numberOfLines={2} />);
  expect(u.getByText("DUR").props.numberOfLines).toBe(2);
  expect(JSON.stringify(u.toJSON())).toContain('"width":16');
});
