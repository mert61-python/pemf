// Author: mertaygn, cglrgrkn
/**
 * YT-25 — yan çevrik telefonda üstteki ileti, açık pencerenin sağ üstündeki X'in üstünde birkaç saniye görünüyordu (basış geçiyordu ama X seçilmiyordu).
 * İleti X'in solunda biter; X yoksa ya da yer yoksa yerinde kalır.
 * GERÇEK: ToastProvider, CloseButton. Sahte: düğüm ölçüsü (`measureInWindow`), kabuk türü.
 */
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React, { useContext, useEffect } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { CloseButton } from "@/components/ui/CloseButton";
import { HeaderToastAreaContext, type HeaderToastArea } from "@/components/ui/headerToastArea";
import { openWindow } from "@/components/ui/openWindows";
import { endBeforeClose } from "@/components/ui/ownStops";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";

type Measure = (x: number, y: number, w: number, h: number) => void;
const SCREEN = 780;
const HEIGHT = 48;
const close = { left: 0, top: 0, height: 0 };
let show: ReturnType<typeof useToast>["showToast"];
let u: ReturnType<typeof render>;
let shut = () => {};
let message = "";

function Page({ area, button }: { area: HeaderToastArea | null; button: boolean }) {
  show = useToast().showToast;
  const give = useContext(HeaderToastAreaContext);
  useEffect(() => give?.(area), [give, area]);
  return button ? <CloseButton onPress={() => {}} testID="x" /> : null;
}
const place = () => {
  let n = u.getByText(message).parent;
  while (n && StyleSheet.flatten(n.props.style)?.position !== "absolute") n = n.parent;
  return { node: n!, style: StyleSheet.flatten(n!.props.style) as { left: number; right?: number; width?: number; top: number } };
};
const right = () => { const { style } = place(); return style.width === undefined ? SCREEN - style.right! : style.left + style.width; };
const draw = (area: HeaderToastArea | null = null, button = true) => { u = render(<ToastProvider><Page area={area} button={button} /></ToastProvider>); };
const open = async (text: string) => { message = text; await act(async () => void show(text)); };
const layout = () => act(async () => { fireEvent(place().node, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 0, height: HEIGHT } } }); });
const window = () => act(async () => { shut = openWindow({}); });

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "web");
  Object.assign(close, { left: 600, top: 30, height: 44 });
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    const isToast = StyleSheet.flatten(this.props?.style)?.position === "absolute";
    if (!isToast) return (cb as Measure)(close.left, close.top, 44, close.height);
    const { style } = place();
    return (cb as Measure)(style.left, style.top, right() - style.left, HEIGHT);
  });
});
afterEach(async () => {
  await act(async () => shut());
  jest.restoreAllMocks();
});

it.each([["üst çubuktaki yerinde", { left: 180, top: 2, width: 500, height: 48 }], ["üst çubuk yokken", null]] as const)(
  "pencere ileti dururken açılırsa ileti X'in solunda biter, yeniden ölçülünce oynamaz; pencere kapanınca yerine döner (%s)", async (_name, area) => {
    draw(area);
    await open("Seans durduruldu.");
    const usual = right();
    expect(usual).toBeGreaterThan(close.left);
    await window();
    expect(right()).toBe(close.left - STOP_BAR_GAP);
    await layout();
    expect(right()).toBe(close.left - STOP_BAR_GAP);
    await act(async () => shut());
    expect(right()).toBe(usual);
  });

it("X sonradan yerini alırsa bir sonraki yerleşimde görülür; X'e değmeyen ileti kısalmaz", async () => {
  draw();
  close.height = 0;
  await window();
  await open("Kaydedildi");
  const usual = right();
  close.height = 44;
  await layout();
  expect(right()).toBe(close.left - STOP_BAR_GAP);
  close.top = 300;
  await open("Silindi");
  expect(right()).toBe(usual);
});

it("X'i olmayan pencerede ileti yerinde kalır", async () => {
  draw(null, false);
  await open("Kaydedildi");
  const usual = right();
  await window();
  expect(right()).toBe(usual);
});

it("geç gelen ölçü: ileti değiştiyse eskisinin ölçüsü yenisini kısaltmaz", async () => {
  const late: (() => void)[] = [];
  draw();
  await window();
  const real = (View as unknown as { prototype: { measureInWindow: jest.Mock } }).prototype.measureInWindow;
  const now = real.getMockImplementation()!;
  real.mockImplementation(function (this: unknown, cb: Measure) { late.push(() => now.call(this, cb)); });
  await open("ilk");
  real.mockImplementation(now);
  close.top = 300;
  await open("ikinci");
  const usual = right();
  close.top = 30;
  await act(async () => late.forEach((answer) => answer()));
  expect(right()).toBe(usual);
});

const TOAST = { left: 100, top: 10, width: 400, height: 50 };
it.each([
  ["X yok", [], 0],
  ["X iletinin sağ ucunda", [{ left: 450, top: 30, width: 44, height: 44 }], 62],
  ["iki X'ten soldakine göre", [{ left: 450, top: 30, width: 44, height: 44 }, { left: 400, top: 20, width: 44, height: 44 }], 112],
  ["X iletinin altında", [{ left: 450, top: 60, width: 44, height: 44 }], 0],
  ["X iletinin üstünde", [{ left: 450, top: -40, width: 44, height: 44 }], 0],
  ["X iletinin sağında", [{ left: 500, top: 30, width: 44, height: 44 }], 0],
  ["X iletinin solunda", [{ left: 50, top: 30, width: 44, height: 44 }], 0],
  ["henüz yerleşmemiş X sayılmaz", [{ left: 450, top: 30, width: 44, height: 0 }], 0],
  ["yer kalmıyorsa yerinde kalır", [{ left: 200, top: 30, width: 44, height: 44 }], 0],
])("endBeforeClose: %s", (_name, found, expected) => {
  expect(endBeforeClose(TOAST, found, 12, 160)).toBe(expected);
});
