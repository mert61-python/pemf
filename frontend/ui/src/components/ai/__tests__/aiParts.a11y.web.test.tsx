/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** Tarayıcıda seçili durum: react-native-web `accessibilityState`i DOM'a yazmaz, ekran okuyucu yalnız `aria-*` özniteliğini görür. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Cat } from "lucide-react-native";
import { CheckRow, Segmented } from "@/components/ai/OptionControls";
import { QuestionCards } from "@/components/ai/QuestionCards";

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const attributes = (role: string, name: string) => Array.from(host.querySelectorAll(`[role="${role}"]`)).map((e) => e.getAttribute(name));

it("seçim şeridi, onay satırı ve soru sekmeleri seçileni `aria-*` ile söyler; değişince güncellenir", () => {
  const draw = (second: boolean) => act(() => root.render(
    <>
      <Segmented items={[{ key: false, label: "Koşullu" }, { key: true, label: "Koşulsuz" }]} value={second} onChange={() => undefined} />
      <CheckRow label="Isı haritası üret" checked={second} onChange={() => undefined} />
      <QuestionCards label="Pamuk nasıl?" value={second ? "ses" : "yuz"} onChange={() => undefined}
        items={[{ key: "yuz", label: "Yüzü", shortLabel: "Yüz", icon: Cat }, { key: "ses", label: "Sesi", shortLabel: "Ses", icon: Cat }]} />
    </>,
  ));
  draw(false);
  expect([attributes("radio", "aria-checked"), attributes("checkbox", "aria-checked"), attributes("tab", "aria-selected")]).toEqual([["true", "false"], ["false"], ["true", "false"]]);
  draw(true);
  expect([attributes("radio", "aria-checked"), attributes("checkbox", "aria-checked"), attributes("tab", "aria-selected")]).toEqual([["false", "true"], ["true"], ["false", "true"]]);
});
