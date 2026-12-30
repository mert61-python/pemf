// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #24 — telefonda «Rapor hazır» penceresinin üç düğmesi (Kapat · Paylaş · Aç) üst üste biniyordu: satır üçe bölününce her pay, kısa yazılı
 * düğmenin en dar hâlinden (`Button` › `dismiss`) küçük kalıyordu. Artık sığmayan satır bölünür, asıl eylem «Aç» en üstte tek başına durur.
 */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));

import React from "react";
import { act, render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet, Text } from "react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { wideWindow } from "@/screens/__tests__/controlScreenKit";
import { uygulamaIciOnay } from "@/services/okBridge";
import { colors } from "@/theme/tokens";

beforeEach(() => { jest.replaceProperty(Platform, "OS", "android"); }); // pencere yalnız telefon uygulamasında ve tarayıcıda uygulama içidir
afterEach(() => jest.restoreAllMocks());

type Node = ReturnType<typeof screen.getByTestId>;
const flat = (n: Node) => StyleSheet.flatten(n.props.style) ?? {};
/** Öğeyi saran, çizilen kutular (içten dışa). */
const boxes = (n: Node): Node[] => { const out: Node[] = []; for (let p = n.parent; p; p = p.parent) if (p.type === "View") out.push(p); return out; };
const BUTTONS = ["onay-penceresi-vazgec", "onay-penceresi-ikinci", "onay-penceresi-onay"];
/** Çizilen stillerden satırlar: her satıra sığan düğmeler, soldan sağa, üstten alta. */
function rows(cardWidth: number, ids: string[]): string[][] {
  const slots = ids.map((id) => flat(boxes(screen.getByTestId(id))[0]));
  const row = flat(boxes(screen.getByTestId(ids[0]))[1]);
  const footer = flat(boxes(screen.getByTestId(ids[0]))[2]);
  const inner = cardWidth - 2 - 2 * (footer.paddingHorizontal as number);
  const size = (i: number): number => Math.max(Number(slots[i].flexBasis ?? 0), Number(slots[i].minWidth ?? 0));
  const lines: string[][] = [[]];
  let used = 0;
  ids.forEach((id, i) => {
    const next = used + (lines[lines.length - 1].length ? (row.gap as number) : 0) + size(i);
    if (String(row.flexWrap).startsWith("wrap") && next > inner) { lines.push([id]); used = size(i); } else { lines[lines.length - 1].push(id); used = next; }
  });
  for (const line of lines) {
    const share = (inner - (line.length - 1) * (row.gap as number)) / line.length;
    for (const id of line) expect([id, share >= Number(flat(screen.getByTestId(id)).minWidth)]).toEqual([id, true]); // düğme payından taşmaz
  }
  return row.flexWrap === "wrap-reverse" ? lines.reverse() : lines;
}
async function ask(second: boolean) {
  render(<ApprovalDialogProvider><Text>içerik</Text></ApprovalDialogProvider>);
  await act(async () => { void uygulamaIciOnay({ baslik: "Rapor hazır", govde: "PEMF_Rapor.pdf", tur: "onay", vazgecEtiketi: "Kapat", onayEtiketi: "Aç", ikinci: second ? { etiket: "Paylaş", sec: jest.fn() } : undefined }); });
}

it.each([320, 360, 412])("KRİTİK: %i px telefonda üç düğme üst üste binmez; «Aç» en üstte, tek başına ve vurgulu", async (width) => {
  wideWindow(width, 800);
  await ask(true);
  expect(rows(width - 24, BUTTONS)).toEqual([["onay-penceresi-onay"], ["onay-penceresi-vazgec", "onay-penceresi-ikinci"]]);
  expect(flat(screen.getByTestId("onay-penceresi-onay")).backgroundColor).toBe(colors.accent);
});

it("iki düğmeli soru telefonda yine yan yana, bilgisayarda düğmeler tek satırda", async () => {
  wideWindow(360, 800);
  await ask(false);
  const two = [BUTTONS[0], BUTTONS[2]];
  expect(rows(336, two)).toEqual([two]);
  screen.unmount();
  wideWindow();
  await ask(true);
  expect(rows(520, BUTTONS)).toEqual([BUTTONS]);
});
