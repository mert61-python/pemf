// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 GE-K1 (sahip telefonda gördü: S23 Ultra, Android 16) — PIN penceresinde klavye kutuyu ve «Geçiş Yap»ı örtüyordu: kart klavyeyi bilmiyordu.
 * SÖZLEŞME: klavye açıkken kart kalan yere sığar, eylem satırı ve ACİL DURDUR klavyenin üstündedir; kapanınca her şey eski hâline döner; web değişmez.
 * Burada düzenin SAYILARI sınanır; gerçek klavye telefonda ölçülür. GERÇEK: kart, ModalEmergencyStop, useKeyboardLift, useKeyboard.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
const mockInsets = { top: 24, bottom: 48, left: 0, right: 0 };
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => mockInsets }));
let mockStop: { bottomOffset?: number; onYukseklik?: (h: number) => void } = {};
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: (p: object) => { mockStop = p; return null; } }));

import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet, Text } from "react-native";
import { act, render, screen, within } from "@testing-library/react-native";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { STOP_BAR_COMPACT_WIDTH, STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { KAV_BEHAVIOR_PENCERE } from "@/hooks/useKeyboard";

let listeners: Record<string, ((e?: object) => void)[]>;
const realOS = Platform.OS;
/** Android klavyesi: olay, gezinme çubuğunu SAYMADAN yüksekliği verir. */
const keyboard = (height: number) => act(() => (listeners[height ? "keyboardDidShow" : "keyboardDidHide"] ?? []).forEach((f) => f({ endCoordinates: { height } })));
const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, number & string>;
const open = (align: "auto" | "center" = "auto") => render(
  <ScrollableModalCard visible onRequestClose={jest.fn()} align={align} title="Hekim Değiştir" header={<Text>ek başlık</Text>} testID="w"
    footer={<ModalActions><Button label="Kapat" /><Button label="Geçiş Yap" /></ModalActions>}>
    <TextField label="PIN" />
  </ScrollableModalCard>,
);
const titles = () => [screen.queryByText("Hekim Değiştir") !== null, screen.queryByText("ek başlık") !== null];

beforeEach(() => {
  (Platform as { OS: string }).OS = "android";
  Object.assign(mockInsets, { top: 24, bottom: 48, right: 0 });
  mockWindow.now = { width: 412, height: 915, shellKind: "bottom", isShort: false };
  listeners = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: () => void) => {
    (listeners[name] ||= []).push(f);
    return { remove: jest.fn() };
  }) as never);
});
afterEach(() => { (Platform as { OS: string }).OS = realOS; jest.restoreAllMocks(); });

it("KRİTİK: pencere, ekranlarla AYNI klavye kuralını kullanır (Android'de kapalı ayrı kural yok)", () => {
  const u = open();
  expect(u.UNSAFE_getByType(KeyboardAvoidingView).props.behavior).toBe(KAV_BEHAVIOR_PENCERE);
  expect(KAV_BEHAVIOR_PENCERE).toBe("padding");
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
  const { maxHeight, paddingBottom } = flat("w");
  expect([paddingBottom, maxHeight > 915 - 24 - 336 - 20, maxHeight <= 915 - 24 - 336]).toEqual([0, true, true]);
});
