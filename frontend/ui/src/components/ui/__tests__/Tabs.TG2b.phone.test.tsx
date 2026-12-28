// Author: mertaygn, cglrgrkn
/** Telefonda sekmeler tek sırada: simge üstte, kısa ad altta (tasarım s. 140, 144); büyük yazıda iki sıraya iner, ad kesilmez. */
import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Star } from "lucide-react-native";
import { Tabs } from "@/components/ui/Tabs";

const windowSize = (width: number, height: number, fontScale = 1) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale });
const style = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as { flexBasis?: number | string; flexDirection?: string };
const items = (short = true) => [
  { key: "preset", label: "Hazır ayar (literatür)", shortLabel: short ? "Hazır ayar" : undefined, icon: <Star />, testID: "t-preset" },
  { key: "manual", label: "Manuel", testID: "t-manual" },
  { key: "saved", label: "Kayıtlı ayarım", shortLabel: short ? "Kayıtlı" : undefined, testID: "t-saved" },
  { key: "broken", label: "Bozuk", disabled: true, testID: "t-broken" },
];
const draw = (short?: boolean, onChange = jest.fn()) => render(<Tabs items={items(short)} value="manual" onChange={onChange} />);

it("telefonda kısa ad yazar, sesli okumada tam ad; genişte tam ad", () => {
  windowSize(390, 844);
  const phone = draw();
  expect(phone.getByText("Hazır ayar")).toBeTruthy();
  expect(phone.getByLabelText("Hazır ayar (literatür)")).toBeTruthy();
  expect(style(phone.getByTestId("t-preset"))).toMatchObject({ flexDirection: "column", flexBasis: 0 });
  phone.unmount();
  windowSize(1280, 800);
  const wide = draw();
  expect(wide.getByText("Hazır ayar (literatür)")).toBeTruthy();
  expect(style(wide.getByTestId("t-preset")).flexDirection).toBe("row");
});

it("genişte adlar çubuğa sığmıyorsa kısalır (1280 px'te 'AI Pro' tek başına ikinci satıra düşüyordu); yer açılınca tam ad döner", () => {
  windowSize(1280, 720);
  const u = render(<Tabs items={items()} value="manual" onChange={jest.fn()} testID="bar" />);
  const layout = (width: number) => fireEvent(u.getByTestId("bar"), "layout", { nativeEvent: { layout: { width, height: 52 } } });
  layout(520);
  expect(u.getByText("Hazır ayar")).toBeTruthy();
  expect(u.getByLabelText("Hazır ayar (literatür)")).toBeTruthy();
  expect(style(u.getByTestId("t-preset")).flexDirection).toBe("row");
  layout(340); // 880 × 600'ün sol sütunu: kısa adlar da sığmaz, simge üste geçer
  expect([u.getByText("Hazır ayar"), style(u.getByTestId("t-preset")).flexDirection]).toEqual([expect.anything(), "column"]);
  layout(900);
  expect(u.getByText("Hazır ayar (literatür)")).toBeTruthy();
});

it("yazı büyütülünce dört sekme iki sıraya iner; kısa adı olmayan sekme çubuğu eskisi gibi kalır", () => {
  windowSize(360, 800, 2);
  const large = draw();
  expect(style(large.getByTestId("t-preset"))).toMatchObject({ flexDirection: "column", flexBasis: "40%" });
  large.unmount();
  expect(style(draw(false).getByTestId("t-preset")).flexDirection).toBe("row");
});

it("kapalı sekme basılmaz ve kapalı olduğunu söyler", () => {
  const onChange = jest.fn();
  const u = draw(true, onChange);
  fireEvent.press(u.getByTestId("t-broken"));
  expect(onChange).not.toHaveBeenCalled();
  expect(u.getByTestId("t-broken").props.accessibilityState).toEqual({ selected: false, disabled: true });
  fireEvent.press(u.getByTestId("t-saved"));
  expect(onChange).toHaveBeenCalledWith("saved");
});

it("çubuk kabından taşmaz: sığmayan sekme alta iner; telefonda aralık dar (Sensörler'de 'Son 30 sn' ekranın dışındaydı)", () => {
  const bar = (width: number) => {
    windowSize(width, 823);
    const u = render(<Tabs items={[{ key: "all", label: "Tümü", testID: "t-all" }]} value="all" onChange={jest.fn()} testID="bar" />);
    const found = [StyleSheet.flatten(u.getByTestId("bar").props.style), StyleSheet.flatten(u.getByTestId("t-all").props.style)];
    u.unmount();
    return found;
  };
  const [phone, phoneTab] = bar(384);
  const [, wideTab] = bar(1280);
  expect(phone).toMatchObject({ flexWrap: "wrap", maxWidth: "100%" });
  expect(phoneTab.paddingHorizontal).toBeLessThan(wideTab.paddingHorizontal);
});
