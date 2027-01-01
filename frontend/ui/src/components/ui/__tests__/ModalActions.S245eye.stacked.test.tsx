// Author: mertaygn, cglrgrkn
/** Göz R1-32 / R2-25: dik telefonda üç düğme 2 + 1 kırılıyordu. Orada alt alta, asıl düğme en üstte; iki düğme ve geniş pencere yan yana kalır. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, View } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { Button } from "@/components/ui/Button";
import { ModalActions } from "@/components/ui/ScrollableModalCard";

const phone = { width: 390, height: 844, shellKind: "bottom" as const };
const lowPhone = { width: 844, height: 390, shellKind: "rail" as const };
const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const };

const show = (labels: string[]) => {
  render(<View testID="box"><ModalActions>{labels.map((l) => <Button key={l} label={l} />)}{null}</ModalActions></View>);
  const tree = screen.toJSON() as unknown as { children: { props: { style: object } }[] };
  return { order: screen.getAllByRole("button").map((b) => b.props.accessibilityLabel), stacked: StyleSheet.flatten(tree.children[0].props.style) as { flexDirection?: string; alignItems?: string } };
};

it("KRİTİK: dik telefonda üç düğme alt alta, tam genişlikte, asıl düğme en üstte", () => {
  mockWindow.now = phone;
  const { order, stacked } = show(["Çıkış yap", "Kapat", "Hesap ekle"]);
  expect(order).toEqual(["Hesap ekle", "Kapat", "Çıkış yap"]);
  expect([stacked.flexDirection, stacked.alignItems]).toEqual([undefined, "stretch"]);
});

it.each([
  ["telefonda iki düğme", phone, ["Vazgeç", "Kaydet"]],
  ["yan çevrik telefonda üç düğme", lowPhone, ["Çıkış yap", "Kapat", "Hesap ekle"]],
  ["bilgisayarda üç düğme", desktop, ["Çıkış yap", "Kapat", "Hesap ekle"]],
] as const)("%s: yan yana, sıra aynı", (_name, size, labels) => {
  mockWindow.now = size;
  const { order, stacked } = show([...labels]);
  expect(order).toEqual(labels);
  expect(stacked.flexDirection).toBe("row");
});
