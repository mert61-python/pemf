// Author: mertaygn, cglrgrkn
/** Listenin araç satırı: geniş ekranda sekmeler, arama ve yazılı düğmeler tek satırda; telefonda düğmeler simge, adları ekran okuyucuda. */
import React from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { Plus } from "lucide-react-native";

let mockWidth = 1000;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ ...jest.requireActual("@/hooks/useResponsive").useResponsive(), contentWidth: mockWidth }) }));

import { ListToolbar, SearchField, TOOLBAR_COMPACT, ToolbarButton } from "@/components/ui/ListToolbar";
import { colors } from "@/theme/tokens";

const onPress = jest.fn();
const onText = jest.fn();
const draw = (width: number, props: Partial<React.ComponentProps<typeof ToolbarButton>> = {}) => {
  mockWidth = width;
  return render(
    <ListToolbar
      tabs={<Text>sekmeler</Text>}
      search={<SearchField label="Hasta ara" placeholder="Ad ya da sahip" value="Mi" onChangeText={onText} testID="ara" />}
      actions={<ToolbarButton label="Hasta ekle" icon={<Plus />} onPress={onPress} testID="ekle" {...props} />}
    />,
  );
};
const style = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
/** Ekrandaki sıra: sekmeler aramadan önce mi? */
const order = (u: ReturnType<typeof draw>) =>
  u.UNSAFE_root.findAll((n: { type: unknown; props: { children?: unknown } }) => n.type === TextInput || n.props.children === "sekmeler").map((n: { type: unknown }) => (n.type === TextInput ? "ara" : "sekme"))[0];

beforeEach(() => { onPress.mockClear(); onText.mockClear(); });

it("geniş: sekmeler başta, düğme yazısıyla; basınca çalışır", () => {
  const u = draw(TOOLBAR_COMPACT);
  expect(order(u)).toBe("sekme");
  expect(within(u.getByTestId("ekle")).queryByText("Hasta ekle")).not.toBeNull();
  fireEvent.press(u.getByTestId("ekle"));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("KRİTİK (telefon): arama ve simge düğmesi önce, sekmeler altta; düğmenin adı ekran okuyucuda, hedefi ≥ 44 px", () => {
  const u = draw(TOOLBAR_COMPACT - 1, { primary: true });
  expect(order(u)).toBe("ara");
  expect(u.queryByText("Hasta ekle")).toBeNull();
  const button = u.getByLabelText("Hasta ekle");
  expect(Math.min(Number(style(button).width), Number(style(button).height))).toBeGreaterThanOrEqual(44);
  expect(style(button).backgroundColor).toBe(colors.accent);
  fireEvent.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("telefon: asıl olmayan düğme dolu değil; kapalıysa basılmaz; ayrı erişilebilirlik adı verilebilir", () => {
  const u = draw(320, { accessibilityLabel: "Yeni hasta kaydı", disabled: true });
  const button = u.getByLabelText("Yeni hasta kaydı");
  expect(style(button).backgroundColor).not.toBe(colors.accent);
  fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

it("arama kutusu: adı, yer tutucusu ve yazılanı iletir", () => {
  const u = draw(320);
  const box = u.getByLabelText("Hasta ara");
  expect([box.props.placeholder, box.props.value]).toEqual(["Ad ya da sahip", "Mi"]);
  fireEvent.changeText(box, "Mia");
  expect(onText).toHaveBeenCalledWith("Mia");
});

it("yalnız sekme varsa telefonda boş satır çizilmez", () => {
  mockWidth = 320;
  const u = render(<ListToolbar tabs={<Text>sekmeler</Text>} />);
  const rows = u.UNSAFE_root.findAll((n: { type: unknown; props: { style?: unknown } }) => n.type === "View" && style(n).flexDirection === "row");
  expect(rows).toHaveLength(0);
  expect(u.queryByText("sekmeler")).not.toBeNull();
});
