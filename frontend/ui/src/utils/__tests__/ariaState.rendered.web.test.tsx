/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** The shared rule as the browser gets it: real components, real react-native-web, real DOM attributes. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { useState } from "react";
import { Settings } from "lucide-react-native";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { ShellNavButton } from "@/components/ui/ShellNavButton";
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
  await s.ciz(<>{[true, false].map((on) => <ShellNavButton key={String(on)} label="Ayarlar" active={on} onPress={() => undefined} place="sidebar" icon={Settings} testID={`menu-${on}`} />)}</>);
  expect(aria(el("menu-true"))).toEqual({ "aria-current": "page" });
  expect(aria(el("menu-false"))).toEqual({});
});

it("a one-of-several choice is announced as checked / not checked", async () => {
  await s.ciz(<KosulSecici kosulsuz onDegis={() => undefined} testID="kosul" />);
  expect(Array.from(document.querySelectorAll('[data-testid="kosul"] [role="radio"]')).map((e) => e.getAttribute("aria-checked")).sort()).toEqual(["false", "true"]);
});

it("a disabled control still says so (from its own `disabled`)", async () => {
  await s.ciz(<IconButton label="Aç" onPress={() => undefined} disabled testID="icon">{null}</IconButton>);
  expect(aria(el("icon"))).toEqual({ "aria-disabled": "true" });
});
