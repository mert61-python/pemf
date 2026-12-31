// Author: mertaygn, cglrgrkn
/** Kabuk menüsünün düğmesi üç yerde de aynı: ad kesilmez, dokunma alanı en az 44 px, seçili öğe ekran okuyucuya söylenir. */
import React from "react";
import { Platform, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { House } from "lucide-react-native";
import { ShellNavButton, type ShellNavButtonProps } from "@/components/ui/ShellNavButton";

const draw = (over: Partial<ShellNavButtonProps> = {}) =>
  render(<ShellNavButton label="Ana Ekran" icon={House} active={false} place="sidebar" onPress={jest.fn()} testID="menu-x" {...over} />);
const style = (u: ReturnType<typeof render>) => StyleSheet.flatten(u.getByTestId("menu-x").props.style) as Record<string, number>;
const eskiOS = Platform.OS;
afterEach(() => { (Platform as { OS: string }).OS = eskiOS; });

it.each(["sidebar", "rail", "bottom"] as const)("%s: dokunma alanı ≥ 44, ad iki satıra inebilir, seçili bilgisi okunur", (place) => {
  const u = draw({ place, active: true });
  expect(style(u).minHeight).toBeGreaterThanOrEqual(44);
  expect(u.getByText("Ana Ekran").props.numberOfLines).toBe(2);
  expect(u.getByTestId("menu-x").props.accessibilityState).toMatchObject({ selected: true });
  expect(u.getByTestId("menu-x").props["aria-current"]).toBe("page");
});

it("açılır grup açık / kapalı söyler; içindeki satır içeri kayar", () => {
  expect(draw({ expanded: false }).getByTestId("menu-x").props.accessibilityState).toMatchObject({ expanded: false });
  expect(draw({ expanded: true }).getByTestId("menu-x").props.accessibilityState).toMatchObject({ expanded: true });
  expect(style(draw({ nested: true })).marginLeft).toBeGreaterThan(0);
  expect(style(draw({ nested: true, place: "rail" })).marginLeft).toBeUndefined();
});

it("320 px (web): yer daralınca yalnız iki sözcüklü adlar daralır; 'Hastalar' 0,1 px bile daralmaz, yoksa ortadan bölünür", () => {
  (Platform as { OS: string }).OS = "web";
  const word = style(draw({ place: "bottom", text: "Geçmiş" })).flexShrink;
  const words = style(draw({ place: "bottom", text: "Daha Fazla" })).flexShrink;
  expect([word, words]).toEqual([0, 1]);
  expect(style(draw({ place: "rail", text: "Daha Fazla" })).flexShrink).toBeUndefined();
});

it("KRİTİK: telefonun yazısı 2 katına çıkınca dar menüde ad en çok 1,3 kat büyür, yoksa «Seans» bile sığmaz; kenar çubuğunda sınır yok", () => {
  const zoom = (place: ShellNavButtonProps["place"]) => draw({ place }).getByText("Ana Ekran").props.maxFontSizeMultiplier;
  expect([zoom("bottom"), zoom("rail"), zoom("sidebar")]).toEqual([1.3, 1.3, undefined]);
});

it("DA-50: alt menüde tek sözcüklük ad bölünmez, küçülür; web'de iki satıra iner", () => {
  (Platform as { OS: string }).OS = "android";
  expect(draw({ place: "bottom", text: "Hayvanlarım" }).getByText("Hayvanlarım").props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
  (Platform as { OS: string }).OS = "web";
  expect(draw({ place: "bottom", text: "Hayvanlarım" }).getByText("Hayvanlarım").props.numberOfLines).toBe(2);
});
