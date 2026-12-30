/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #36 — çok kayıt seçilince sağdaki «Seçilenler» sütunu uzuyor, «Seçilenleri Sil» ekranın altında kalıyordu. Düğme artık görünen alanın dibinde
 * durur. Yapışan şerit en yakın KAYDIRMA KABINA yapışır; panelin `overflow: hidden`'ı onu kap yaptığı için şerit tek başına yetmez.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from "react";
import { Panel } from "@/components/ui/Panel";
import { SelectionPanel } from "@/components/ui/SelectBar";
import { ekranEni, Sahne } from "../../../context/__tests__/operatorRig";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(() => s.sok());
const node = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

it("KRİTİK: silme düğmesinin şeridi yapışkandır ve panelle arasında kaydırma kabı yoktur", async () => {
  ekranEni(1440, 900);
  const items = Array.from({ length: 60 }, (_, i) => ({ key: String(i), title: `Kayıt ${i}` }));
  await s.ciz(<SelectionPanel items={items} seciliSayi={60} onSil={() => undefined} testID="s" />);
  let strip = node("s-sil");
  while (getComputedStyle(strip).position !== "sticky") strip = strip.parentElement!; // yoksa null'da düşer
  const panel = node("s-panel");
  expect(panel.contains(strip)).toBe(true);
  for (let p = strip.parentElement!; ; p = p.parentElement!) {
    expect([p.dataset.testid, getComputedStyle(p).overflowY]).not.toEqual([p.dataset.testid, expect.stringMatching(/hidden|auto|scroll/)]);
    if (p === panel) break;
  }
});

it("şeridi yapışmayan kenarsız panel köşesinden taşan satırı eskisi gibi keser", async () => {
  ekranEni(1440, 900);
  await s.ciz(<Panel flush testID="list" />);
  expect(getComputedStyle(node("list")).overflowY).toBe("hidden");
});
