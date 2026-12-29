// Author: mertaygn, cglrgrkn
/** GK6 YENİ-9: ekrana çizilmeyen duyuru telefonda işletim sisteminin ekran okuyucusuna gider. */
import { AccessibilityInfo } from "react-native";
import { announce } from "@/utils/announce";

it("KRİTİK: metin ekran okuyucuya söylenir", () => {
  const say = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  announce("Pamuk için seans başladı · 30 dk");
  expect(say.mock.calls).toEqual([["Pamuk için seans başladı · 30 dk"]]);
});
