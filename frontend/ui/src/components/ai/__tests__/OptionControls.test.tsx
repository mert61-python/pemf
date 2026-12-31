// Author: mertaygn, cglrgrkn
/** Seçim şeridi ve onay satırı: seçileni ekran okuyucuya söyler, seçenek adı kesilmez, kapalıyken basılmaz. Tarayıcı: `aiParts.a11y.web.test.tsx`. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Check } from "lucide-react-native";
import { CheckRow, Segmented } from "@/components/ai/OptionControls";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;
/** Öbeğin kabı (basılmaz → `getByRole` görmez). */
const group = () => screen.root.find((n: Node) => n.type === ("View" as never) && n.props.accessibilityRole === "radiogroup");

const change = jest.fn();
beforeEach(() => { change.mockClear(); });
const items = [{ key: "dikey", label: "Dikey", testID: "dikey" }, { key: "yatay", label: "Yatay", accessibilityLabel: "Yara yönü: Yatay" }];
const states = () => screen.getAllByRole("radio").map((r) => [r.props.accessibilityLabel, r.props.accessibilityState.checked, r.props.accessibilityState.selected]);

it("seçileni işaretler ve basılanı bildirir; adı görünen etiketinden gelir", () => {
  const u = render(<Segmented label="Yara yönü" items={items} value="dikey" onChange={change} testID="yon" />);
  expect(states()).toEqual([["Dikey", true, true], ["Yara yönü: Yatay", false, false]]);
  expect(group().props.accessibilityLabel).toBe("Yara yönü");
  expect(screen.getByText("Yara yönü")).toBeTruthy();
  fireEvent.press(screen.getByText("Yatay"));
  expect(change).toHaveBeenCalledWith("yatay");
  u.rerender(<Segmented accessibilityLabel="Analiz koşulu" items={items} value={null} onChange={change} />);
  expect(states().map(([, checked]) => checked)).toEqual([false, false]); // henüz seçilmedi
  expect(group().props.accessibilityLabel).toBe("Analiz koşulu");
  expect(screen.queryAllByText("Yara yönü")).toHaveLength(0);
});

it("KRİTİK: uzun seçenek şeridin dışına taşmaz, kendi içinde ikinci satıra iner (İngilizce, yazı büyütülmüş telefon)", () => {
  render(<Segmented items={items} value="dikey" onChange={change} />);
  expect(flat(screen.getByTestId("dikey").props.style).maxWidth).toBe("100%");
});

it("kapalı şerit basılmaz ve kapalı olduğunu söyler", () => {
  render(<Segmented items={items} value="dikey" onChange={change} disabled />);
  fireEvent.press(screen.getByText("Yatay"));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getAllByRole("radio").map((r) => r.props.accessibilityState.disabled)).toEqual([true, true]);
});

it("sığmayan seçenek alt satıra iner, adı kesilmez", () => {
  render(<Segmented items={items} value="dikey" onChange={change} />);
  expect(flat(group().props.style)).toMatchObject({ flexWrap: "wrap", flexShrink: 1 });
  expect(screen.getByText("Dikey").props.numberOfLines).toBeUndefined();
});

it("`block`: şerit kabını doldurur, seçenekler eşit genişliktedir. KARŞIT: varsayılanda içeriği kadar", () => {
  const u = render(<Segmented items={items} value="dikey" onChange={change} block />);
  const grows = () => [group(), screen.getByTestId("dikey")].map((n) => flat(n.props.style).flexGrow);
  expect(grows()).toEqual([1, 1]);
  u.rerender(<Segmented items={items} value="dikey" onChange={change} />);
  expect(grows()).toEqual([undefined, undefined]);
});

it("onay satırı: basınca tersini bildirir; işaret yalnız seçiliyken; ipucu hem yazar hem okunur", () => {
  const u = render(<CheckRow testID="onay" label="Isı haritası üret" hint="Analiz biraz uzar" checked={false} onChange={change} />);
  const box = () => screen.getByRole("checkbox");
  expect([box().props.accessibilityLabel, box().props.accessibilityState.checked, box().props.accessibilityHint]).toEqual(["Isı haritası üret", false, "Analiz biraz uzar"]);
  expect(screen.UNSAFE_queryAllByType(Check)).toHaveLength(0);
  fireEvent.press(box());
  expect(change).toHaveBeenLastCalledWith(true);
  u.rerender(<CheckRow label="Isı haritası üret" accessibilityLabel="Ses ısı haritası üret" checked onChange={change} />);
  expect([box().props.accessibilityLabel, box().props.accessibilityState.checked]).toEqual(["Ses ısı haritası üret", true]);
  expect(screen.UNSAFE_queryAllByType(Check)).toHaveLength(1);
  expect(screen.queryAllByText("Analiz biraz uzar")).toHaveLength(0);
  fireEvent.press(box());
  expect(change).toHaveBeenLastCalledWith(false);
  change.mockClear();
  u.rerender(<CheckRow label="Isı haritası üret" checked onChange={change} disabled />);
  fireEvent.press(box());
  expect(change).not.toHaveBeenCalled();
  expect(box().props.accessibilityState.disabled).toBe(true);
});
