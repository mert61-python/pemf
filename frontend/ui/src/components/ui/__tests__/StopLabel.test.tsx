// Author: mertaygn, cglrgrkn
/** TG2b — ACİL DURDUR yazısının ortak içi: yazı kesilmez / kısaltılmaz (Y222), simge yazının satırını büyütmez. */
import React from "react";
import { StyleSheet, Text } from "react-native";
import { CircleX } from "lucide-react-native";
import { render } from "@testing-library/react-native";
import { StopLabel } from "@/components/ui/StopLabel";
import { colors } from "@/theme/tokens";

it("KRİTİK: yazı olduğu gibi, satır sınırı yok; simge yazının satır yüksekliğini geçmez, düğmenin yazı renginde", () => {
  const u = render(<StopLabel text="ACİL DURDUR" textStyle={{ fontSize: 20, color: colors.onStop }} />);
  const label = u.getByText("ACİL DURDUR");
  expect(label.props.numberOfLines).toBeUndefined();
  expect(StyleSheet.flatten(label.props.style)).toMatchObject({ fontSize: 20, color: colors.onStop, flexShrink: 1 });
  expect(JSON.stringify(u.toJSON())).toContain('"width":23'); // 20 × 1,15 < satır yüksekliği (≈ 24)
});

it("dar düğmede '(7 bobin)' sayısından ayrılıp alt satıra bölünmez; başka yazı değişmez", () => {
  const shown = (text: string) => render(<StopLabel text={text} textStyle={{}} />).UNSAFE_getByType(Text).props.children;
  expect(shown("ACİL DURDUR (7 bobin)")).toBe("ACİL DURDUR (7\u00a0bobin)");
  expect(shown("ACİL DURDUR — TÜM BOBİNLER")).toBe("ACİL DURDUR — TÜM BOBİNLER");
});

it("dar düğmede yazı sarar, simge EZİLMEZ (web'de svg varsayılan olarak küçülür: 320 px'te 20 yerine 17 px çiziliyordu)", () => {
  const u = render(<StopLabel text="ACİL DURDUR" textStyle={{ fontSize: 17 }} />);
  expect(StyleSheet.flatten(u.UNSAFE_getByType(CircleX).props.style)).toMatchObject({ flexShrink: 0 });
});

it("boyu verilmeyen yazıda da simge çizilir; çağıranın satır sınırı geçer", () => {
  const u = render(<StopLabel text="DUR" textStyle={{}} numberOfLines={2} />);
  expect(u.getByText("DUR").props.numberOfLines).toBe(2);
  expect(JSON.stringify(u.toJSON())).toContain('"width":16');
});
