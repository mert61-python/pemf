// Author: mertaygn, cglrgrkn
/** BG92 — ortak pencereler kapanınca altlarındaki ekran parmağın altına gelir: hepsi bunu işaretler, bobin başlatan basış o an işlenmez. */
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { screenJustChanged } from "@/hooks/useTapGuard";

const anchor = { current: null };
const none = () => {};
const WINDOWS: [string, (visible: boolean) => React.ReactElement][] = [
  ["ScrollableModalCard", (visible) => <ScrollableModalCard visible={visible} onRequestClose={none}><Text>a</Text></ScrollableModalCard>],
  ["MenuPopup", (visible) => <MenuPopup visible={visible} onClose={none} title="a"><Text>a</Text></MenuPopup>],
  ["ActionMenu", (visible) => <ActionMenu visible={visible} onClose={none} anchor={anchor} title="a" items={[]} />],
];

let minute = 0;
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(Date.now() + ++minute * 60_000); }); // önceki testin işareti geride kalır
afterEach(() => jest.useRealTimers());

it.each(WINDOWS)("KRİTİK: %s kapanınca işaretler, açılınca işaretlemez", (_name, draw) => {
  const u = render(draw(true));
  expect(screenJustChanged()).toBe(false);
  u.rerender(draw(false));
  expect(screenJustChanged()).toBe(true);
});
