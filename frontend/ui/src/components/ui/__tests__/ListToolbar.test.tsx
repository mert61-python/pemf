// Author: mertaygn, cglrgrkn
/** Listenin araç satırı: geniş ekranda sekmeler, arama ve yazılı düğmeler tek satırda; telefonda düğmeler simge, adları ekran okuyucuda. */
import React from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { Plus } from "lucide-react-native";

let mockWidth = 1000;
let mockLandscape = false;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ ...jest.requireActual("@/hooks/useResponsive").useResponsive(), contentWidth: mockWidth, isLandscapePhone: mockLandscape }) }));

import { ListToolbar, SearchField, TOOLBAR_COMPACT, ToolbarButton } from "@/components/ui/ListToolbar";
import { SIDE_BY_SIDE_MIN } from "@/theme/design";
import { setWindow } from "../../domain/__tests__/windowSize";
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

beforeEach(() => { onPress.mockClear(); onText.mockClear(); mockLandscape = false; });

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

it("KRİTİK: çok dar içerikte (320 px telefon) arama kendi satırında durur; düğmelerin yanında ezilmez", () => {
  const together = (width: number) => {
    const u = draw(width);
    interface Node { type: unknown; props: { style?: unknown; testID?: string }; findAll: (f: (x: Node) => boolean) => Node[] }
    const has = (n: Node, id: string) => n.findAll((x) => x.props.testID === id).length > 0;
    const rows = u.UNSAFE_root.findAll((n: Node) => typeof n.type === "string" && style(n).flexDirection === "row" && has(n, "ara") && has(n, "ekle"));
    expect([u.queryByTestId("ara") !== null, u.queryByTestId("ekle") !== null]).toEqual([true, true]);
    u.unmount();
    return rows.length > 0;
  };
  expect([together(299), together(300)]).toEqual([false, true]);
});

it("yan çevrik telefon: sekmeler başta, hepsi tek satırda; düğmeler yalnız simge. Yan yana düzenin sığdığı genişlikte yazı geri gelir", () => {
  mockLandscape = true;
  for (const [width, words] of [[TOOLBAR_COMPACT, false], [SIDE_BY_SIDE_MIN - 1, false], [SIDE_BY_SIDE_MIN, true]] as const) {
    const u = draw(width);
    expect([width, order(u), within(u.getByTestId("ekle")).queryByText("Hasta ekle") !== null]).toEqual([width, "sekme", words]);
    u.unmount();
  }
});

it("telefon: asıl olmayan düğme dolu değil; kapalıysa basılmaz; ayrı erişilebilirlik adı verilebilir", () => {
  const u = draw(320, { accessibilityLabel: "Yeni hasta kaydı", disabled: true });
  const button = u.getByLabelText("Yeni hasta kaydı");
  expect(style(button).backgroundColor).not.toBe(colors.accent);
  fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

it("KRİTİK (telefon): tek satırda arama kutusu daralabilir, yoksa düğmeler ekranın kenar payını aşar; sarabilen çubukta (tablet) dar kalmaz, düğme alta iner", () => {
  const box = (width: number) => {
    const u = draw(width);
    const [kutu] = u.UNSAFE_root.findAll((n: { type: unknown; props: { style?: unknown } }) => n.type === "View" && style(n).flexBasis === 200);
    const min = style(kutu).minWidth;
    u.unmount();
    return min;
  };
  expect([box(328), box(TOOLBAR_COMPACT)]).toEqual([96, 160]);
});

it("arama kutusu: adı, yer tutucusu ve yazılanı iletir", () => {
  setWindow(1280);
  const u = draw(1000);
  const box = u.getByLabelText("Hasta ara");
  expect([box.props.placeholder, box.props.value]).toEqual(["Ad ya da sahip", "Mi"]);
  fireEvent.changeText(box, "Mia");
  expect(onText).toHaveBeenCalledWith("Mia");
});

it("KRİTİK: yer tutucu kutuya sığmıyorsa yarım kalmaz, 'Ara…' yazar; ekran okuyucunun duyduğu ad değişmez. Yazı büyütülünce de öyle", () => {
  const shown = (boxWidth: number | null, fontScale = 1, screenWidth = 390) => {
    setWindow(screenWidth, 844, fontScale);
    const u = render(<SearchField label="Hasta ara" placeholder="Hasta veya Sahip Ara..." value="" onChangeText={onText} testID="ara" />);
    if (boxWidth !== null) fireEvent(u.getByTestId("ara").parent!.parent!, "layout", { nativeEvent: { layout: { width: boxWidth } } });
    const text = u.getByLabelText("Hasta ara").props.placeholder;
    u.unmount();
    return text;
  };
  expect([shown(214), shown(280), shown(280, 1.3)]).toEqual(["Ara…", "Hasta veya Sahip Ara...", "Ara…"]);
  expect([shown(null), shown(null, 1, 1280)]).toEqual(["Ara…", "Hasta veya Sahip Ara..."]); // ölçülmeden önce
});

it("ekranın bölümleri iki düzende de en önde: geniş ekranda aynı satırda, telefonda aramanın üstünde", () => {
  for (const width of [TOOLBAR_COMPACT, 320]) {
    mockWidth = width;
    const u = render(<ListToolbar sections={<Text>bölümler</Text>} tabs={<Text>sekmeler</Text>} search={<Text>arama</Text>} />);
    const texts = u.UNSAFE_root.findAllByType(Text).map((n: { props: { children?: unknown } }) => n.props.children);
    expect(texts).toEqual(width === 320 ? ["bölümler", "arama", "sekmeler"] : ["bölümler", "sekmeler", "arama"]);
    u.unmount();
  }
});

it("menü açan simge düğmesi açık olduğunu bildirir; ötekilerde bu bilgi yoktur", () => {
  const u = draw(320, { expanded: true });
  expect(u.getByTestId("ekle").props.accessibilityState.expanded).toBe(true);
  u.unmount();
  expect(draw(320).getByTestId("ekle").props.accessibilityState.expanded).toBeUndefined();
});

it("yalnız sekme varsa telefonda boş satır çizilmez", () => {
  mockWidth = 320;
  const u = render(<ListToolbar tabs={<Text>sekmeler</Text>} />);
  const rows = u.UNSAFE_root.findAll((n: { type: unknown; props: { style?: unknown } }) => n.type === "View" && style(n).flexDirection === "row");
  expect(rows).toHaveLength(0);
  expect(u.queryByText("sekmeler")).not.toBeNull();
});
