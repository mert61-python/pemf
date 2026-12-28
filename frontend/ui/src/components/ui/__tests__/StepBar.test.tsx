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
  for (const name of four) expect(screen.getByText(name).props.numberOfLines).toBeUndefined(); // ad kesilmez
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
