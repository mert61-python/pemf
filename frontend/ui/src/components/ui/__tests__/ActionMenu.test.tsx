// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 36, 37, 143) — düğmenin menüsü: bilgisayarda düğmenin altında (yer yoksa üstünde) açılır, telefonda alttan yapraktır. Telefon
 * uygulamasında bu ayrı pencere kabuğun ACİL DURDUR'unu örter → kendi çubuğunu çizer ve son satır onun altında kalmaz (Y221).
 */
const mockStop = jest.fn();
jest.mock("@/components/ui/ModalEmergencyStop", () => ({
  ModalEmergencyStop: (p: { onHeight?: (h: number) => void }) => {
    mockStop(p);
    const { View } = require("react-native");
    return <View testID="acil-durdur" />;
  },
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 10, left: 0, right: 0 }) }));
let mockWindow: Record<string, unknown> = {};
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));

import React from "react";
import { Modal, Platform, StyleSheet, View } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { FileText, Trash2 } from "lucide-react-native";
import { ActionMenu, menuPlace, type MenuAction } from "@/components/ui/ActionMenu";
import { getDesign } from "@/theme/design";
import { colors } from "@/theme/tokens";

const desktop = { width: 1440, height: 900, contentWidth: 1180, shellKind: "sidebar" };
const phone = { width: 390, height: 844, contentWidth: 358, shellKind: "bottom" };
const flat = (id: string) => (StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {}) as Record<string, unknown>;
const anchorAt = (x: number, y: number, w: number, h: number) =>
  ({ current: { measureInWindow: (f: (...n: number[]) => void) => f(x, y, w, h) } }) as unknown as React.RefObject<View | null>;
const onClose = jest.fn();
const onNote = jest.fn();
const onDelete = jest.fn();
const ITEMS: MenuAction[] = [
  { key: "note", label: "Not", icon: <FileText />, onPress: onNote, testID: "note" },
  { key: "delete", label: "Sil", icon: <Trash2 />, onPress: onDelete, danger: true, divided: true, accessibilityLabel: "Pamuk kaydını sil", testID: "delete" },
];
const show = (p: Partial<React.ComponentProps<typeof ActionMenu>> = {}) => (
  <ActionMenu visible onClose={onClose} anchor={anchorAt(1300, 200, 44, 44)} title="Pamuk · 16:40" items={ITEMS} testID="menu" {...p} />
);
const realOS = Platform.OS;
beforeEach(() => { mockWindow = desktop; onClose.mockClear(); onNote.mockClear(); onDelete.mockClear(); });
afterEach(() => { (Platform as { OS: string }).OS = realOS; });

it("KRİTİK: satıra basınca önce menü kapanır, sonra iş yapılır; dışına basınca yalnız kapanır", () => {
  const order: string[] = [];
  onClose.mockImplementation(() => order.push("close"));
  onNote.mockImplementation(() => order.push("note"));
  render(show());
  fireEvent.press(screen.getByTestId("note"));
  expect(order).toEqual(["close", "note"]);
  fireEvent.press(screen.getByTestId("menu-perde"));
  expect(order).toEqual(["close", "note", "close"]);
  fireEvent.press(screen.getByTestId("menu")); // satır aralığı
  expect(order).toHaveLength(3);
  expect(onDelete).not.toHaveBeenCalled();
  onClose.mockReset();
  onNote.mockReset();
});

it("bilgisayarda düğmenin sağ kenarına dayanır, başlık yalnız sesli; kapalıyken çizilmez", () => {
  const u = render(show());
  expect(flat("menu")).toMatchObject({ position: "absolute", right: 1440 - 1344, top: 248 });
  expect(screen.queryByText("Pamuk · 16:40")).toBeNull();
  expect(screen.getByTestId("menu").props.accessibilityLabel).toBe("Pamuk · 16:40");
  expect(screen.getByLabelText("Pamuk kaydını sil")).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByText("Sil").props.style).color).toBe(colors.dangerText);
  expect(StyleSheet.flatten(screen.getByText("Not").props.style).color).toBe(colors.text);
  expect(u.UNSAFE_getByType(Modal).props.animationType).toBe("none");
  u.rerender(show({ visible: false }));
  expect(screen.queryByTestId("menu")).toBeNull();
  u.rerender(show({ testID: undefined, anchor: { current: null } })); // düğme ölçülemezse köşede açılır
  expect(StyleSheet.flatten(screen.getByLabelText("Pamuk · 16:40").props.style)).toMatchObject({ right: 8, top: 32 });
});

it("telefonda alttan yaprak: başlığı yazar, X kapatır; KRİTİK: son satır ACİL DURDUR çubuğunun üstünde kalır", () => {
  mockWindow = phone;
  const u = render(show());
  expect(screen.getByText("Pamuk · 16:40")).toBeTruthy();
  expect(u.UNSAFE_getByType(Modal).props.animationType).toBe("slide");
  expect(screen.getByTestId("acil-durdur")).toBeTruthy();
  expect(flat("menu").paddingBottom).toBe(10);
  act(() => mockStop.mock.lastCall![0].onHeight(72));
  expect(flat("menu").paddingBottom).toBe(82);
  fireEvent.press(screen.getByLabelText("Kapat"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("seçenek satırı: seçili olan imlenir ve öyle okunur; kapalı satır basılmaz", () => {
  render(show({ items: [
    { key: "mine", label: "Benim", onPress: onNote, selected: true, testID: "mine" },
    { key: "all", label: "Tüm Klinik", onPress: onNote, selected: false, testID: "all" },
    { key: "pdf", label: "PDF · 0 seans", icon: <FileText />, onPress: onNote, disabled: true, testID: "pdf" },
  ] }));
  expect(["mine", "all"].map((id) => [screen.getByTestId(id).props.accessibilityRole, screen.getByTestId(id).props.accessibilityState.checked])).toEqual([["radio", true], ["radio", false]]);
  expect([screen.getByTestId("pdf").props.accessibilityRole, screen.getByTestId("pdf").props.accessibilityState.disabled]).toEqual(["menuitem", true]);
  expect(StyleSheet.flatten(screen.getByText("PDF · 0 seans").props.style).color).toBe(colors.textTertiary);
  fireEvent.press(screen.getByTestId("pdf"));
  expect(onNote).not.toHaveBeenCalled();
});

describe("menuPlace", () => {
  const d = getDesign({ phone: false, owner: false, large: false });
  const page = { width: 1440, height: 900, top: 0, bottom: 0 };
  it("altta yer varsa altta, yoksa üstte; ikisinde de dar yer varsa geniş olanda ve o yerle sınırlı", () => {
    expect(menuPlace({ x: 1300, y: 100, width: 44, height: 44 }, 4, page, d)).toMatchObject({ top: 148, right: 96 });
    const above = menuPlace({ x: 1300, y: 800, width: 44, height: 44 }, 4, page, d);
    expect(above).toMatchObject({ bottom: 104, maxHeight: 788 });
    expect(above).not.toHaveProperty("top");
    expect(menuPlace({ x: 1300, y: 100, width: 44, height: 44 }, 40, page, d)).toMatchObject({ top: 148, maxHeight: 744 });
  });
  it("ekranın sağ kenarına yapışmaz; ölçülmeden tarayıcıda görünmez, telefonda görünür", () => {
    expect(menuPlace({ x: 1400, y: 100, width: 44, height: 44 }, 2, page, d)).toMatchObject({ right: 8 });
    (Platform as { OS: string }).OS = "web";
    expect(menuPlace(null, 2, page, d)).toMatchObject({ opacity: 0 });
    (Platform as { OS: string }).OS = "android";
    expect(menuPlace(null, 2, page, d)).toMatchObject({ opacity: 1 });
  });
});
