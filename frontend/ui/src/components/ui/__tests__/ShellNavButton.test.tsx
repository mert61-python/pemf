// Author: mertaygn, cglrgrkn
/** Kabuk menüsünün düğmesi üç yerde de aynı: ad kesilmez, dokunma alanı en az 44 px, seçili öğe ekran okuyucuya söylenir. */
import React from "react";
import { Platform, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { House } from "lucide-react-native";
import { ShellNavButton, type ShellNavButtonProps } from "@/components/ui/ShellNavButton";
import { BAR_MIN_SCALE, RAIL_MIN_FONT } from "@/hooks/useNavLabelFit";
import en from "@/i18n/en/shell.json";
import tr from "@/i18n/tr/shell.json";
import { RAIL_WIDTH } from "@/theme/layout";
import { widthInEm } from "@/theme/fonts";

let mockScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => ({ width: 824, height: 384, scale: 3, fontScale: mockScale }) }));

const draw = (over: Partial<ShellNavButtonProps> = {}) =>
  render(<ShellNavButton label="Ana Ekran" icon={House} active={false} place="sidebar" onPress={jest.fn()} testID="menu-x" {...over} />);
const style = (u: ReturnType<typeof render>) => StyleSheet.flatten(u.getByTestId("menu-x").props.style) as Record<string, number>;
const eskiOS = Platform.OS;
afterEach(() => { (Platform as { OS: string }).OS = eskiOS; mockScale = 1; });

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

it.each([1, 1.3, 2])("KRİTİK: yan telefonda «Hayvanlarım» bölünmez, küçülür; 11 px'in altına inmez (UX-108), yazı %s kat büyütülmüşken de", (zoom) => {
  (Platform as { OS: string }).OS = "android";
  mockScale = zoom;
  const name = draw({ place: "rail", text: "Hayvanlarım" }).getByText("Hayvanlarım").props;
  expect(name).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
  const drawnFont = StyleSheet.flatten(name.style).fontSize * Math.min(zoom, name.maxFontSizeMultiplier);
  expect(drawnFont * name.minimumFontScale).toBeCloseTo(RAIL_MIN_FONT, 5);
  expect(draw({ place: "rail", text: "Ana Ekran" }).getByText("Ana Ekran").props.numberOfLines).toBe(2); // iki sözcük iki satıra iner
  expect(draw({ place: "bottom", text: "Seans" }).getByText("Seans").props.minimumFontScale).toBe(BAR_MIN_SCALE);
});

it("KRİTİK: bütün menü adlarının her sözcüğü, iki dilde ve en geniş yazı tipinde, 11 px'te rayın enine sığar", () => {
  const button = style(draw({ place: "rail" }));
  const room = RAIL_WIDTH - 1 /* kenar */ - 2 * 4 /* rayın iç boşluğu */ - 2 * button.paddingHorizontal;
  const words = [...Object.values(tr.menu), ...Object.values(en.menu), tr.cikis.baslik, en.cikis.baslik].flatMap((name) => name.split(" "));
  expect(words).toContain("Hayvanlarım");
  expect(words.filter((word) => widthInEm(word) * RAIL_MIN_FONT > room)).toEqual([]);
});
