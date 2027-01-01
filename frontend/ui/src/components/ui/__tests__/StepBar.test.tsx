// Author: mertaygn, cglrgrkn
/** Adım çizgisi: geçilen işaretli, bulunulan halkalı, gelecek boş; ekran okuyucu tek cümle okur. Telefonda dörtten çok adımın adı çizilmez. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet } from "react-native";
import { render, screen, within } from "@testing-library/react-native";
import { Check } from "lucide-react-native";
import { StepBar } from "@/components/ui/StepBar";
import { colors } from "@/theme/tokens";

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
const four = ["Hedef", "Hazırlık", "Öneri", "Seans"];
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;

it.each([["geniş", desktop], ["telefon", phone]])("%s: geçilen adım işaretli, bulunulan vurgulu, sıradaki yalnız numara", (_, size) => {
  mockWindow.now = size;
  render(<StepBar names={four} current={2} label="Adım 2 / 4: Hazırlık" testID="adimlar" />);
  expect(screen.getByLabelText("Adım 2 / 4: Hazırlık").props.testID).toBe("adimlar");
  expect(within(screen.getByTestId("adimlar-1-done")).UNSAFE_queryAllByType(Check)).toHaveLength(1);
  expect(within(screen.getByTestId("adimlar-1-done")).queryByText("1")).toBeNull();
  expect(flat(within(screen.getByTestId("adimlar-2-now")).getByText("2").props.style).color).toBe(colors.accent);
  expect(flat(within(screen.getByTestId("adimlar-3-next")).getByText("3").props.style).color).toBe(colors.textSecondary);
  expect(screen.UNSAFE_queryAllByType(Check)).toHaveLength(1);
  for (const name of four) expect([screen.getByText(name).props.numberOfLines, screen.getByText(name).props.maxFontSizeMultiplier]).toEqual([undefined, 1.3]); // ad kesilmez, bölünmez
});

it("KRİTİK: geçilmiş ama bitmemiş adım tik almaz, numarası yazar", () => {
  mockWindow.now = desktop;
  render(<StepBar names={four} current={4} unfinished={[1, 4]} label="x" testID="adimlar" />);
  const first = within(screen.getByTestId("adimlar-1-skipped"));
  expect(first.getByText("1")).toBeTruthy();
  expect(first.UNSAFE_queryAllByType(Check)).toHaveLength(0);
  expect(screen.getByTestId("adimlar-2-done")).toBeTruthy();
  expect(screen.getByTestId("adimlar-4-now")).toBeTruthy(); // bulunulan adım her durumda vurgulu
});

it("telefon: adımlar eş genişlikte; çizgi önceki dairenin sağından bu dairenin soluna uzanır, dairelerin içinden geçmez", () => {
  mockWindow.now = phone;
  render(<StepBar names={four} current={2} label="x" testID="a" />);
  expect(["a-1-done", "a-2-now", "a-4-next"].map((id) => { const st = flat(screen.getByTestId(id).props.style); return [st.flexGrow, st.flexBasis]; })).toEqual([[1, 0], [1, 0], [1, 0]]);
  const line = flat((screen.getByTestId("a-2-now").children[0] as unknown as { props: { style: unknown } }).props.style);
  const [gap, radiusOf] = [flat(screen.getByTestId("a").props.style).gap as number, (flat((screen.getByTestId("a-1-done").children[0] as unknown as { props: { style: unknown } }).props.style).width as number) / 2];
  expect([line.position, line.left, line.right]).toEqual(["absolute", "-50%", "50%"]);
  expect((line.marginLeft as number) + gap).toBeGreaterThan(radiusOf); // önceki dairenin merkezinden ölçülür
  expect(line.marginRight as number).toBeGreaterThan(radiusOf);
  expect(screen.getByTestId("a-1-done").children).toHaveLength(2); // ilk adımda çizgi yok: ekranın kenarına uzanmaz
});

it("beş adımda telefonda yalnız daireler; geniş ekranda adlar da yazar", () => {
  const five = [...four, "Bitti"];
  mockWindow.now = phone;
  const u = render(<StepBar names={five} current={5} label="Adım 5 / 5: Bitti" testID="k" />);
  expect(screen.queryByText("Hedef")).toBeNull();
  expect(screen.getByText("5")).toBeTruthy();
  mockWindow.now = desktop;
  u.rerender(<StepBar names={five} current={5} label="Adım 5 / 5: Bitti" testID="k" />);
  expect(screen.getByText("Hedef")).toBeTruthy();
});
