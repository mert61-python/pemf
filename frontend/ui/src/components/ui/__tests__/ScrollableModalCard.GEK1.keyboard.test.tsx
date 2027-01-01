// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 GE-K1 (sahip telefonda gördü: S23 Ultra, Android 16) — PIN penceresinde klavye kutuyu ve «Geçiş Yap»ı örtüyordu: kart klavyeyi bilmiyordu.
 * SÖZLEŞME: klavye açıkken kart kalan yere sığar, eylem satırı ve ACİL DURDUR klavyenin üstündedir; kapanınca her şey eski hâline döner; web değişmez.
 * Burada düzenin SAYILARI sınanır; gerçek klavye telefonda ölçülür. GERÇEK: kart, KeyboardRoom, ModalEmergencyStop, useKeyboardLift, useKeyboard.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
const mockInsets = { top: 24, bottom: 48, left: 0, right: 0 };
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => mockInsets }));
let mockStop: { bottomOffset?: number; onYukseklik?: (h: number) => void } = {};
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: object) => { mockStop = p; return null; } }));

import { Keyboard, Platform, StyleSheet, Text } from "react-native";
import { act, render, screen, within } from "@testing-library/react-native";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { STOP_BAR_COMPACT_WIDTH, STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { HIDE_MS } from "@/hooks/useKeyboardLift";

let listeners: Record<string, ((e?: object) => void)[]>;
const realOS = Platform.OS;
/** Android klavyesi: olay, gezinme çubuğunu SAYMADAN yüksekliği verir. */
const keyboard = (height: number) => act(() => (listeners[height ? "keyboardDidShow" : "keyboardDidHide"] ?? []).forEach((f) => f({ endCoordinates: { height } })));
/** Android «kapandı» der demez klavye kaymaya başlar; kayma bitince. */
const slid = () => act(() => { jest.advanceTimersByTime(HIDE_MS); });
const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, number & string>;
const open = (align: "auto" | "center" = "auto") => render(
  <ScrollableModalCard visible onRequestClose={jest.fn()} align={align} title="Hekim Değiştir" header={<Text>ek başlık</Text>} testID="w"
    footer={<ModalActions><Button label="Kapat" /><Button label="Geçiş Yap" /></ModalActions>}>
    <TextField label="PIN" />
  </ScrollableModalCard>,
);
const titles = () => [screen.queryByText("Hekim Değiştir") !== null, screen.queryByText("ek başlık") !== null];

beforeEach(() => {
  jest.useFakeTimers();
  (Platform as { OS: string }).OS = "android";
  Object.assign(mockInsets, { top: 24, bottom: 48, right: 0 });
  mockWindow.now = { width: 412, height: 915, shellKind: "bottom", isShort: false };
  listeners = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: () => void) => {
    (listeners[name] ||= []).push(f);
    return { remove: jest.fn() };
  }) as never);
});
afterEach(() => { (Platform as { OS: string }).OS = realOS; jest.restoreAllMocks(); jest.useRealTimers(); });

it("KRİTİK (GE-3): klavye zaten açıkken açılan pencerede de kart ve ACİL DURDUR klavyenin üstünde", () => {
  jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
  jest.spyOn(Keyboard, "metrics").mockReturnValue({ screenX: 0, screenY: 577, width: 412, height: 290 });
  open();
  expect([flat("w-alan").paddingBottom, mockStop.bottomOffset]).toEqual([48 + 290, 290]);
  expect(flat("w").maxHeight).toBeLessThanOrEqual(915 - 24 - 48 - 290);
});

it("KRİTİK: klavye KAPANIRKEN kart ve ACİL DURDUR, kayma bitene dek yerinde; sonra birlikte iner. Yeniden açılırsa inmez", () => {
  open();
  keyboard(290);
  const at = () => [flat("w-alan").paddingBottom, mockStop.bottomOffset];
  keyboard(0);
  expect(at()).toEqual([338, 290]);
  act(() => { jest.advanceTimersByTime(HIDE_MS - 1); });
  expect(at()).toEqual([338, 290]);
  keyboard(250);
  slid();
  expect(at()).toEqual([298, 250]);
  keyboard(0);
  slid();
  expect(at()).toEqual([undefined, 0]);
});

it("yüzen klavye yer kaplamaz: Android'in eksi yüksekliği ACİL DURDUR'u aşağı itmez", () => {
  open();
  keyboard(-48);
  expect([flat("w-alan").paddingBottom, mockStop.bottomOffset]).toEqual([48, 0]);
});

it.each([
  ["S23 Ultra", 412, 915, 290],
  ["küçük telefon", 320, 640, 240],
])("KRİTİK (%s): kart klavyenin üstünde kalan yere sığar; başlık, kutu ve düğmeler durur; klavye kapanınca eski hâline döner", (_n, width, height, kb) => {
  mockWindow.now = { width, height, shellKind: "bottom", isShort: false };
  open();
  const idle = [flat("w").maxHeight, flat("w").paddingBottom];
  keyboard(kb);
  expect(flat("w").maxHeight).toBeLessThanOrEqual(height - mockInsets.top - mockInsets.bottom - kb);
  expect(flat("w").maxHeight).toBeGreaterThan(250);
  expect(flat("w").paddingBottom).toBe(0); // gezinme çubuğu klavyenin altında: yaprağın altında boşluk kalmaz
  expect(titles()).toEqual([true, true]);
  expect(within(screen.getByTestId("w-govde")).queryByText("Geçiş Yap") === null).toBe(true);
  expect(screen.getByText("Geçiş Yap")).toBeTruthy();
  keyboard(0);
  slid();
  expect([flat("w").maxHeight, flat("w").paddingBottom]).toEqual(idle);
});

it("KRİTİK: ACİL DURDUR klavyenin üstünde durur, kart onun da üstünde biter; yer azalınca yalnız başlık çekilir", () => {
  mockWindow.now = { width: 320, height: 640, shellKind: "bottom", isShort: false };
  open();
  expect(mockStop.bottomOffset).toBe(0);
  keyboard(240);
  act(() => mockStop.onYukseklik!(78));
  expect(mockStop.bottomOffset).toBe(240);
  expect(flat("w").maxHeight).toBeLessThanOrEqual(640 - 24 - 48 - 240 - 78 - STOP_BAR_GAP);
  expect(flat("w-perde").paddingBottom).toBe(78 + STOP_BAR_GAP);
  expect(titles()).toEqual([false, false]);
  expect([screen.queryByLabelText("PIN") !== null, screen.queryByText("Geçiş Yap") !== null, flat("w").flexDirection]).toEqual([true, true, undefined]);
  act(() => mockStop.onYukseklik!(0));
  expect(titles()).toEqual([true, true]);
});

it("KRİTİK (yan çevrik telefon): düğmeler kutunun yanına geçer, ACİL DURDUR kartın sağında kalır; ikisi de alçak şeridi daraltmaz", () => {
  mockWindow.now = { width: 915, height: 412, shellKind: "rail", isShort: true };
  Object.assign(mockInsets, { top: 24, bottom: 0, right: 48 });
  open("center");
  expect([flat("w").flexDirection, titles()]).toEqual([undefined, [true, true]]);
  keyboard(220);
  const alone = flat("w").maxHeight;
  expect([flat("w").flexDirection, titles()]).toEqual(["row", [false, false]]);
  expect(alone).toBeLessThanOrEqual(412 - 24 - 220);
  expect(flat("w-perde").paddingRight).toBeUndefined();
  act(() => mockStop.onYukseklik!(56));
  expect(flat("w").maxHeight).toBe(alone);
  expect([flat("w-perde").paddingBottom, flat("w-perde").paddingRight]).toEqual([0, 48 + STOP_BAR_COMPACT_WIDTH + 2 * STOP_BAR_GAP]);
});

it("KRİTİK (iPhone): bildirilen yükseklik alt güvenli alanı sayar → boşluk iki kez eklenmez", () => {
  (Platform as { OS: string }).OS = "ios";
  Object.assign(mockInsets, { bottom: 34 });
  open();
  act(() => listeners.keyboardWillShow.forEach((f) => f({ endCoordinates: { height: 336 } })));
  expect(mockStop.bottomOffset).toBe(336 - 34); // çubuk kendi `bottom`una 34'ü ekler
  expect(flat("w-alan").paddingBottom).toBe(336);
  const { maxHeight, paddingBottom } = flat("w");
  expect([paddingBottom, maxHeight > 915 - 24 - 336 - 20, maxHeight <= 915 - 24 - 336]).toEqual([0, true, true]);
  act(() => listeners.keyboardWillHide.forEach((f) => f())); // iPhone haberi kaymadan ÖNCE verir, yerleşim onunla iner
  expect([flat("w-alan").paddingBottom, mockStop.bottomOffset]).toEqual([undefined, 0]);
});
