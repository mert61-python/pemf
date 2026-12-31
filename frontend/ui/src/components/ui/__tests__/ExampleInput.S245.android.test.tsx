// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #2 — Samsung'da yalnız ÖRNEK yazı ("ör. 140", "Hasta veya Sahip Ara…") telefonun kendi el yazısı tipiyle çiziliyordu; yazılan değer doğru
 * tipteydi. Android'de örnek yazıyı kutu değil ekran çizer; kutunun kendi örneği görünmez kalır (ekran okuyucu ve testler onu okur).
 */
import React from "react";
import { Platform, StyleSheet, TextInput } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { ExampleInput } from "@/components/ui/ExampleInput";
import { SearchField } from "@/components/ui/ListToolbar";
import { TextField } from "@/components/ui/TextField";
import { colors } from "@/theme/tokens";

const os = Platform.OS;
afterEach(() => { Platform.OS = os; });

const field = (props: Partial<React.ComponentProps<typeof TextField>> = {}) => <TextField label="Nabız" placeholder="ör. 140" value="" testID="kutu" {...props} />;
type View = ReturnType<typeof render>;
const drawn = (u: View) => u.queryAllByText("ör. 140", { includeHiddenElements: true });
const input = (u: View) => u.UNSAFE_getByType(TextInput);

it("KRİTİK: Android'de örnek yazı ayrı çizilir, kutununki görünmez; değer yazılınca kalkar, silinince döner", () => {
  Platform.OS = "android";
  const u = render(field());
  expect(drawn(u)).toHaveLength(1);
  expect(StyleSheet.flatten(drawn(u)[0].props.style)).toMatchObject({ color: colors.textTertiary, fontSize: StyleSheet.flatten(input(u).props.style).fontSize, fontWeight: "500" });
  expect([input(u).props.placeholder, input(u).props.placeholderTextColor]).toEqual(["ör. 140", "transparent"]);
  u.rerender(field({ value: "8" }));
  expect(drawn(u)).toHaveLength(0);
  u.rerender(field({ value: "" }));
  expect(drawn(u)).toHaveLength(1);
});

it("KRİTİK: çizilen örnek dokunuşu almaz ve ekran okuyucuya ikinci kez okunmaz", () => {
  Platform.OS = "android";
  const u = render(field());
  expect(u.queryAllByText("ör. 140")).toHaveLength(0);
  let box = drawn(u)[0].parent;
  while (box && box.props.pointerEvents === undefined) box = box.parent;
  expect([box?.props.pointerEvents, box?.props.importantForAccessibility]).toEqual(["none", "no-hide-descendants"]);
});

it("örnek yazısı olmayan kutuda hiçbir şey çizilmez; çok satırlı kutuda örnek üstten başlar ve sarar", () => {
  Platform.OS = "android";
  expect(drawn(render(field({ placeholder: undefined })))).toHaveLength(0);
  const [single, tall] = [drawn(render(field()))[0], drawn(render(field({ multiline: true })))[0]];
  expect([single.props.numberOfLines, tall.props.numberOfLines]).toEqual([1, undefined]);
  expect(StyleSheet.flatten(tall.props.style).paddingVertical).toBeGreaterThan(StyleSheet.flatten(single.props.style).paddingVertical);
});

it("KRİTİK: arama kutusu aynı parçayı kullanır; yazılan arama metni örneği kaldırır", () => {
  Platform.OS = "android";
  const onChangeText = jest.fn();
  const search = (value: string) => <SearchField label="Hasta ara" placeholder="Hasta veya Sahip Ara…" value={value} onChangeText={onChangeText} testID="ara" />;
  const u = render(search(""));
  const shown = () => u.queryAllByText(input(u).props.placeholder, { includeHiddenElements: true });
  expect([shown().length, input(u).props.placeholderTextColor]).toEqual([1, "transparent"]);
  fireEvent.changeText(u.getByTestId("ara"), "Pam");
  expect(onChangeText).toHaveBeenCalledWith("Pam");
  u.rerender(search("Pam"));
  expect(shown()).toHaveLength(0);
});

it.each(["ios", "web"] as const)("KARŞIT: %s'ta kutunun kendi örneği görünür, ikinci yazı çizilmez", (platform) => {
  Platform.OS = platform;
  const u = render(field());
  expect(drawn(u)).toHaveLength(0);
  expect(input(u).props.placeholderTextColor).toBe(colors.textTertiary);
});

it("biçimi verilmeyen kutuda da örnek yazı çizilir", () => {
  Platform.OS = "android";
  const u = render(<ExampleInput placeholder="ör. 140" value="" />);
  expect(StyleSheet.flatten(drawn(u)[0].props.style).color).toBe(colors.textTertiary);
});

it("KRİTİK: Android'de kutunun `flex: 1`i çerçevededir, kutuda kalmaz: orada yükseklik olur, uzun not yazılınca kutu büyümezdi", () => {
  Platform.OS = "android";
  const u = render(field({ multiline: true }));
  const own = StyleSheet.flatten(input(u).props.style);
  expect([own.flex, own.flexGrow, own.flexBasis]).toEqual([undefined, undefined, undefined]);
  expect(own.minHeight).toBeGreaterThan(0);
  Platform.OS = "ios";
  expect(StyleSheet.flatten(input(render(field())).props.style).flex).toBe(1);
});
