// Author: mertaygn, cglrgrkn
/**
 * GK6a YENİ-A15 (web) — kabuğun ACİL DURDUR çubuğu açık pencerenin üstünde durur; Geçmiş'te «Not» satırı tam altında kalıyordu ve oraya
 * dokunan seansı durduruyordu. Çubuk hangi pencerenin üstünde duruyorsa o pencere onun kapladığı yeri boş bırakır; çubuk kalkınca geri alır.
 * Çubuğun yerini kabuk bildirir (`setShellStopSpace`; ölçüsü AppShell.BG4). Gerçek tarayıcı ölçümü: DENETIM/ZINCIR/d24/DB2B.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }) }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
let mockWindow: object;
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow }));

import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet, Text, View } from "react-native";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { ImageStage } from "@/components/ui/ImageStage";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { openWindow, setShellStopSpace, useTopWindow } from "@/components/ui/openWindows";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { sahteRay, sahteTelefon } from "../../../hooks/__tests__/responsiveMock";

type Box = { paddingBottom?: number; maxHeight?: number; top?: number; bottom?: number };
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Box;
/** Pencerenin içeriği ekranın altından en az bu kadar yukarıda biter. */
const free: Record<string, (height: number) => number> = {
  perde: () => style("w-perde").paddingBottom!,
  yaprak: () => style("w").paddingBottom!,
  menu: (height) => { const s = style("w"); return s.bottom ?? height - s.top! - s.maxHeight!; },
};
const none = () => {};
const items = [{ key: "n", label: "Not", onPress: none }, { key: "s", label: "Sil", onPress: none }];
/** Düğmenin ekrandaki yeri: menü onun altına (üstte) ya da üstüne (dipte) açılır. */
const anchorAt = (y: number) => ({ current: { measureInWindow: (cb: (...n: number[]) => void) => cb(700, y, 40, 40) } as unknown as View });
const web = { isWeb: true, isNative: false };
const PHONE = sahteTelefon(web);
const SHORT_PHONE = sahteTelefon({ ...web, width: 390, height: 480, isShort: true });
const LANDSCAPE = sahteRay({ ...web, width: 844, height: 390, isShort: true, isLandscape: true, isLandscapePhone: true, layout: "phone", sidebarWidth: 72 });
const SHORT_WINDOW = sahteRay({ ...web, width: 1024, height: 480, isShort: true, isLandscape: true, isLandscapePhone: true, layout: "desktop", isTablet: false, isDesktop: true });
const TABLET = sahteRay(web);
const card = (align?: "bottom") => <ScrollableModalCard visible align={align} onRequestClose={none} testID="w" title="Kart"><Text>g</Text></ScrollableModalCard>;
const popup = <MenuPopup visible onClose={none} title="Menü" testID="w"><Text>g</Text></MenuPopup>;
const action = (y: number) => <ActionMenu visible onClose={none} anchor={anchorAt(y)} title="Menü" items={items} testID="w" />;
type Shape = ReturnType<typeof sahteTelefon>;
const CASES: [string, Shape, React.ReactElement, (height: number) => number][] = [
  ["ortadaki kart · telefon", PHONE, card(), free.perde],
  ["ortadaki kart · kısa pencere", SHORT_PHONE, card(), free.perde],
  ["ortadaki kart · yan telefon", LANDSCAPE, card(), free.perde],
  ["ortadaki kart · dar simge menülü pencere", SHORT_WINDOW, card(), free.perde],
  ["alttan açılan kart · telefon", PHONE, card("bottom"), free.perde],
  ["kabuk menüsü · telefon", PHONE, popup, free.yaprak],
  ["kabuk menüsü · kısa pencere", SHORT_PHONE, popup, free.yaprak],
  ["kabuk menüsü · yan telefon", LANDSCAPE, popup, (h) => h - 56 - style("w").maxHeight!],
  ["düğme menüsü · telefon", PHONE, action(400), free.yaprak],
  ["düğme menüsü · kısa pencere", SHORT_PHONE, action(200), free.yaprak],
  ["düğme menüsü · yan telefon", LANDSCAPE, action(300), free.yaprak],
  ["düğme menüsü · dar simge menülü pencere", SHORT_WINDOW, action(400), free.yaprak],
  ["kabuk menüsü · dar simge menülü pencere", SHORT_WINDOW, popup, (h) => h - 56 - style("w").maxHeight!],
  ["düğme menüsü · tablet, düğme dipte", TABLET, action(900), free.menu],
  ["düğme menüsü · tablet, düğme üstte", TABLET, action(100), free.menu],
];
const BAR = 130;
beforeEach(() => act(() => setShellStopSpace(0)));

it.each(CASES)("KRİTİK: %s — içerik çubuğun kapladığı yerin üstünde biter; çubuk kalkınca yer geri alınır", (_n, size, window, measure) => {
  mockWindow = size;
  render(window);
  const before = measure(size.height);
  act(() => setShellStopSpace(BAR));
  expect(measure(size.height)).toBeGreaterThanOrEqual(BAR);
  expect(measure(size.height) - before).toBeGreaterThan(0);
  act(() => setShellStopSpace(0));
  expect(measure(size.height)).toBe(before);
});

it("KRİTİK SIRA: çubuk ÖNCE ölçülmüşse sonradan açılan pencere de yer bırakır", () => {
  mockWindow = PHONE;
  act(() => setShellStopSpace(BAR));
  render(action(400));
  expect(free.yaprak(PHONE.height)).toBeGreaterThanOrEqual(BAR);
});

it("KRİTİK: eşleştirme rehberi ve tam ekran görüntü de yer bırakır", async () => {
  mockWindow = PHONE;
  act(() => setShellStopSpace(BAR));
  const guide = render(<ToastProvider><DevicePairingGuide visible onClose={none} /></ToastProvider>);
  await act(async () => {});
  let sheet = guide.getByTestId("eslesme-rehberi-kaydirici").parent;
  while (sheet && StyleSheet.flatten(sheet.props.style)?.maxHeight === undefined) sheet = sheet.parent;
  expect(StyleSheet.flatten(sheet!.props.style).paddingBottom).toBeGreaterThanOrEqual(BAR);
  guide.unmount();
  render(<ImageStage sayfalar={[{ ad: "Kare", uri: "data:x", width: 100, height: 100 } as never]} tavanY={200} testID="g" />);
  fireEvent.press(screen.getByTestId("g-tam-ekran"));
  expect(style("g-tam-ekran-kap").paddingBottom).toBe(BAR);
});

it("en üstteki pencere: açılış sırası; kapanan sıradan çıkar", () => {
  const seen: (object | null)[] = [];
  function Reader() { seen.push(useTopWindow()); return null; }
  render(<Reader />);
  const [a, b] = [{}, {}];
  let closeA = none;
  let closeB = none;
  act(() => { closeA = openWindow(a); });
  act(() => { closeB = openWindow(b); });
  act(() => closeA());
  act(() => closeB());
  expect(seen).toEqual([null, a, b, null]);
});
