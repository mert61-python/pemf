/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** The shared rule as the browser gets it: real components, real react-native-web, real DOM attributes. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { AyarBolumListesi } from "@/components/domain/AyarBolumListesi";
import { KosulSecici } from "@/components/domain/AnalizKosulu";
import { Sahne } from "../../context/__tests__/operatorAparati";

let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(async () => { await s.sok(); });
const el = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)!;
const aria = (e: Element) => Object.fromEntries(e.getAttributeNames().filter((n) => n.startsWith("aria-") && n !== "aria-label").map((n) => [n, e.getAttribute(n)]));

it("a chip is announced as pressed / not pressed and follows the choice", async () => {
  function Two() {
    const [on, setOn] = useState(false);
    return <Chip label="Kedi" active={on} onPress={() => setOn(!on)} testID="chip" />;
  }
  await s.ciz(<Two />);
  expect(aria(el("chip"))).toEqual({ "aria-pressed": "false" });
  await s.testIdTikla("chip");
  expect(aria(el("chip"))).toEqual({ "aria-pressed": "true" });
});

it("a menu item says 'current page', not 'pressed'", async () => {
  await s.ciz(<AyarBolumListesi bolumler={["hesap", "hakkinda"]} secili="hakkinda" onSec={() => undefined} etiket={(b) => b} yanYana={false} />);
  expect(aria(el("ayar-bolum-hakkinda"))).toEqual({ "aria-current": "page" });
  expect(aria(el("ayar-bolum-hesap"))).toEqual({});
});

it("a one-of-several choice is announced as checked / not checked", async () => {
  await s.ciz(<KosulSecici kosulsuz onDegis={() => undefined} testID="kosul" />);
  expect(Array.from(document.querySelectorAll('[data-testid="kosul"] [role="radio"]')).map((e) => e.getAttribute("aria-checked")).sort()).toEqual(["false", "true"]);
});

it("a disabled control still says so (from its own `disabled`)", async () => {
  await s.ciz(<IconButton label="Aç" onPress={() => undefined} disabled testID="icon">{null}</IconButton>);
  expect(aria(el("icon"))).toEqual({ "aria-disabled": "true" });
});
