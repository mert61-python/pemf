// Author: mertaygn, cglrgrkn
/** Kedim'in üç sorusu: geniş ekranda soru cümlesi, telefonda simge + tek sözcük; ekran okuyucu iki yerde de soruyu okur. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { AudioLines, Cat } from "lucide-react-native";
import { QuestionCards } from "@/components/ai/QuestionCards";
import { colors } from "@/theme/tokens";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;
/** Öbeğin kabı (basılmaz → `getByRole` görmez). */
const group = () => screen.root.find((n: Node) => n.type === ("View" as never) && n.props.accessibilityRole === "tablist");

const change = jest.fn();
const cards = (
  <QuestionCards label="Pamuk nasıl?" testID="sorular" value="yuz" onChange={change} items={[
    { key: "yuz", label: "Yüzünden ağrı var mı?", shortLabel: "Ağrı", icon: Cat, testID: "yuz" },
    { key: "ses", label: "Miyavlaması ne anlatıyor?", shortLabel: "Ses", icon: AudioLines },
  ]} />
);

it.each([
  ["geniş ekranda soru cümlesi", desktop, ["Yüzünden ağrı var mı?", "Miyavlaması ne anlatıyor?"], ["Ağrı", "Ses"]],
  ["dar bilgisayar penceresinde tek sözcük (cümle karttan taşıyordu)", { ...desktop, width: 640, contentWidth: 350 }, ["Ağrı", "Ses"], ["Yüzünden ağrı var mı?", "Miyavlaması ne anlatıyor?"]],
  ["telefonda tek sözcük", phone, ["Ağrı", "Ses"], ["Yüzünden ağrı var mı?", "Miyavlaması ne anlatıyor?"]],
] as const)("%s; okunan ad hep soru", (_ad, size, shown, hidden) => {
  mockWindow.now = size;
  render(cards);
  expect(shown.map((x) => screen.queryAllByText(x).length)).toEqual([1, 1]);
  expect(hidden.map((x) => screen.queryAllByText(x).length)).toEqual([0, 0]);
  expect(screen.getAllByRole("tab").map((x) => [x.props.accessibilityLabel, x.props.accessibilityState.selected])).toEqual([["Yüzünden ağrı var mı?", true], ["Miyavlaması ne anlatıyor?", false]]);
  expect(group().props.accessibilityLabel).toBe("Pamuk nasıl?");
  expect([Cat, AudioLines].map((x) => screen.UNSAFE_getByType(x).props.color)).toEqual([colors.accent, colors.textSecondary]);
});

it("basılan sorunun anahtarı bildirilir", () => {
  render(cards);
  fireEvent.press(screen.getByRole("tab", { name: "Miyavlaması ne anlatıyor?" }));
  expect(change).toHaveBeenCalledWith("ses");
});
