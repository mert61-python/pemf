// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 GE-K1 — klavye açılınca yazılan kutu, etiketi ve çerçevesiyle görünür kalır. Sıra SHP-5'in: klavye olayı → (dolgu) kaydırma alanı
 * daralır → kaydırma. Ölçüler sahte; gerçek klavye telefonda ölçülür.
 */
import { useRef } from "react";
import { Keyboard, Platform, ScrollView, Text, TextInput } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { EDGE_ROOM, LABEL_ROOM, SETTLE_MS, scrollDelta, useFocusedFieldScroll } from "@/hooks/useFocusedFieldScroll";

describe("scrollDelta", () => {
  it.each([
    ["görünüyor", 100, 48, 300, 0],
    ["altta kalmış: kutu + pay kadar", 290, 48, 300, 290 + 48 + EDGE_ROOM - 300],
    ["çerçevesi kesik (giriş ekranı)", 250, 48, 300, 250 + 48 + EDGE_ROOM - 300],
    ["üstte kalmış: etiketi de görünsün", 10, 48, 300, 10 - LABEL_ROOM],
    ["üstten taşmış", -40, 48, 300, -40 - LABEL_ROOM],
    ["alan çok dar: kutunun üstü kesilmez", 20, 48, 60, 20],
    ["dar alanda etiket için alttan çok kaydırılmaz", 4, 48, 70, 4 + 48 + EDGE_ROOM - 70],
    ["kutu alandan uzun: üstü görünür", 0, 400, 300, 0],
  ])("%s", (_name, top, height, view, want) => {
    expect(scrollDelta(top, height, view)).toBe(want);
  });
});

let listeners: Record<string, (() => void)[]>;
const removed = jest.fn();
let fieldY = 0;
/** İçerik şu an bu kadar kaydırılmış. */
let scrolled = 0;
let viewHeight = 0;
const realOS = Platform.OS;
const show = () => act(() => listeners.keyboardDidShow.forEach((f) => f()));

/** `given`: kaydırma alanının başvurusu çağırandadır (kabuk). */
function Form({ active = true, covered = 0, given = false }: { active?: boolean; covered?: number; given?: boolean }) {
  const area = useRef<ScrollView>(null);
  const { ref, events } = useFocusedFieldScroll(active, covered, given ? area : undefined);
  return <ScrollView ref={given ? area : ref} {...events} testID="box"><Text>x</Text></ScrollView>;
}
let scrollTo: jest.Mock;
const open = (props = {}) => {
  const u = render(<Form {...props} />);
  const view = u.UNSAFE_getByType(ScrollView).instance as unknown as { scrollTo: jest.Mock; getNativeScrollRef: () => unknown; getInnerViewRef: () => unknown };
  view.getNativeScrollRef = () => ({ measureInWindow: (f: (...n: number[]) => void) => f(0, 100, 360, viewHeight) });
  view.getInnerViewRef = () => ({ measureInWindow: (f: (...n: number[]) => void) => f(0, 100 - scrolled, 360, 2000) });
  view.scrollTo = scrollTo = jest.fn();
  return u;
};
const layout = () => fireEvent(screen.getByTestId("box"), "layout", { nativeEvent: { layout: { height: viewHeight } } });

beforeEach(() => {
  jest.useFakeTimers();
  listeners = {};
  removed.mockClear();
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: () => void) => {
    (listeners[name] ||= []).push(f);
    return { remove: removed };
  }) as never);
  jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
  jest.spyOn(TextInput.State, "currentlyFocusedInput").mockImplementation((() => ({ measureInWindow: (f: (...n: number[]) => void) => f(0, 100 + fieldY, 360, 48) })) as never);
  fieldY = 260;
  scrolled = 0;
  viewHeight = 600;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  (Platform as { OS: string }).OS = realOS;
});

it.each([["kendi alanı", false], ["çağıranın alanı (kabuk)", true]])("KRİTİK SIRA (%s): klavye olayında kaydırmaz (alan daha daralmadı); alan daralınca kutu + pay kadar, bir kez kaydırır", (_name, given) => {
  open({ given });
  show();
  expect(scrollTo).not.toHaveBeenCalled();
  viewHeight = 280;
  layout();
  expect(scrollTo.mock.calls).toEqual([[{ y: 260 + 48 + EDGE_ROOM - 280, animated: true }]]);
  act(() => { jest.advanceTimersByTime(SETTLE_MS); });
  layout(); // kullanıcının kendi kaydırması ezilmez
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it("alanın boyu değişmezse yedek zamanlayıcı; şu anki kaydırmanın üstüne eklenir (yer ölçülür, olaydan izlenmez)", () => {
  open();
  scrolled = 70;
  viewHeight = 280;
  show();
  act(() => { jest.advanceTimersByTime(SETTLE_MS - 1); });
  expect(scrollTo).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(1); });
  expect(scrollTo).toHaveBeenCalledWith({ y: 70 + 260 + 48 + EDGE_ROOM - 280, animated: true });
});

it("klavye açıkken başka kutuya geçilince o da görünür; klavye kapalıyken ve kutu görünüyorken kaydırma yok", () => {
  open();
  viewHeight = 280;
  const focus = () => { act(() => { screen.getByTestId("box").props.onFocus(); }); act(() => { jest.advanceTimersByTime(SETTLE_MS); }); };
  focus();
  expect(scrollTo).toHaveBeenCalledTimes(1);
  fieldY = 100;
  focus();
  (Keyboard.isVisible as jest.Mock).mockReturnValue(false);
  fieldY = 260;
  focus();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it("KRİTİK (ACİL DURDUR): alanın altını örten çubuk sayılır; çubuk yazarken belirirse kutu yeniden onun üstüne alınır", () => {
  viewHeight = 330;
  const u = open();
  show();
  layout();
  expect(scrollTo).not.toHaveBeenCalled(); // 260 + 48 + 16 < 330: çubuksuz sığıyor
  u.rerender(<Form covered={70} />);
  act(() => { jest.advanceTimersByTime(SETTLE_MS); });
  expect(scrollTo).toHaveBeenCalledWith({ y: 260 + 48 + EDGE_ROOM - (330 - 70), animated: true });
});

it("odakta kutu yoksa kaydırmaz; kapalı pencere dinlemez, kapanınca bekleyen kaydırma düşer", () => {
  const u = open();
  (TextInput.State.currentlyFocusedInput as jest.Mock).mockReturnValue(null);
  show();
  layout();
  show();
  u.rerender(<Form active={false} />);
  act(() => { jest.advanceTimersByTime(SETTLE_MS); });
  layout();
  expect([scrollTo.mock.calls.length, removed.mock.calls.length]).toEqual([0, 1]);
});

it("web'de hiçbir şey bağlanmaz", () => {
  (Platform as { OS: string }).OS = "web";
  const u = open();
  u.rerender(<Form covered={70} />);
  const { onLayout, onFocus } = screen.getByTestId("box").props;
  expect([listeners, onLayout, onFocus]).toEqual([{}, undefined, undefined]);
});
