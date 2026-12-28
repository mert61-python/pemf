// Author: mertaygn, cglrgrkn
/** Analiz seçimi (tasarım s. 41, 95, 141): geniş ekranda sığan sütun kadar kart, telefonda tek panelde satırlar; ad ve açıklama kesilmez. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Cat, Thermometer } from "lucide-react-native";
import { ModuleList, type ModuleItem } from "@/components/ai/ModuleList";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;

const unlock = jest.fn();
const items: ModuleItem<"fgs" | "termal">[] = [
  { id: "fgs", label: "Yüz Ağrısı", desc: "Yüz ifadesinden ağrı puanı", icon: Cat, accessibilityLabel: "Yüz Ağrısı (FGS)" },
  { id: "termal", label: "Termal", desc: "Termal anormallik analizi", icon: Thermometer, lock: { label: "Pro", accessibilityLabel: "Termal kilidini aç", onPress: unlock } },
];
const onOpen = jest.fn();
const list = (columns: 1 | 3 | 4) => <ModuleList items={items} columns={columns} hint="Modülü açar" onOpen={onOpen} testID="moduller" />;
/** Kartın kaplayacağı en, satırdaki kart sayısına göre. */
const cellWidths = () => screen.getByTestId("moduller").children.map((c: Node | string) => typeof c === "string" ? c : flat(c.props.style).width);

beforeEach(() => { onOpen.mockClear(); unlock.mockClear(); });

it.each([
  ["geniş pencere, dört sütun istenir", 1150, 4, "25%"],
  ["geniş pencere, üç sütun istenir", 1150, 3, `${100 / 3}%`],
  ["dar pencerede yalnız ikisi sığar", 640, 4, "50%"],
  ["bir kart bile dar kalıyorsa tek sütun", 200, 4, "100%"],
] as const)("%s", (_ad, contentWidth, columns, width) => {
  mockWindow.now = { ...desktop, contentWidth };
  render(list(columns));
  expect(cellWidths()).toEqual([width, width]);
});

it.each([["geniş ekran", desktop], ["telefon", phone]])("%s: modül okunan adıyla açılır; ad ve açıklama kısaltılmaz", (_ad, size) => {
  mockWindow.now = size;
  render(list(4));
  fireEvent.press(screen.getByRole("button", { name: "Yüz Ağrısı (FGS)" }));
  fireEvent.press(screen.getByRole("button", { name: "Termal" })); // okunan adı verilmeyen modülde görünen ad
  expect(onOpen.mock.calls).toEqual([["fgs"], ["termal"]]);
  for (const { label, desc } of items) {
    expect(screen.getByText(label).props.numberOfLines).toBeUndefined();
    expect(screen.getByText(desc).props.numberOfLines).toBeUndefined();
  }
});

it.each([["geniş ekran", desktop], ["telefon", phone]])("%s: kilit ayrı düğmedir, basınca modül açılmaz; kilitsiz modülde düğme yok", (_ad, size) => {
  mockWindow.now = size;
  render(list(4));
  const locks = screen.getAllByText("Pro");
  expect(locks).toHaveLength(1);
  act(() => { fireEvent.press(screen.getByRole("button", { name: "Termal kilidini aç" })); });
  expect(unlock).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();
});

it("kart ne yapacağını ekran okuyucuya söyler", () => {
  render(list(4));
  expect(screen.getByRole("button", { name: "Yüz Ağrısı (FGS)" }).props.accessibilityHint).toBe("Modülü açar");
});
