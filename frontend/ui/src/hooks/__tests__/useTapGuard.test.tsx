// Author: mertaygn, cglrgrkn
/** BG92 — çift basışın ikincisini yutan süre: `hold()` ile başlar, sürerken yeniden başlatılırsa uzar, ekran sökülünce zamanlayıcı kalmaz. */
import { act, renderHook } from "@testing-library/react-native";
import { closeAfterTapGuard, TAP_GUARD_MS, useTapGuard } from "@/hooks/useTapGuard";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const pass = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

it("KRİTİK: hold → 500 ms tutar, sonra bırakır; sürerken yeniden hold süreyi baştan başlatır", () => {
  expect(TAP_GUARD_MS).toBe(500);
  const { result } = renderHook(() => useTapGuard());
  expect(result.current.held).toBe(false);
  act(() => result.current.hold());
  pass(499);
  expect(result.current.held).toBe(true);
  act(() => result.current.hold());
  pass(499);
  expect(result.current.held).toBe(true);
  pass(1);
  expect(result.current.held).toBe(false);
});

it("ekran sökülünce bekleyen zamanlayıcı kalmaz; hold değişmez kimliktir", () => {
  const { result, rerender, unmount } = renderHook(() => useTapGuard());
  const first = result.current.hold;
  act(() => result.current.hold());
  rerender({});
  expect(result.current.hold).toBe(first);
  unmount();
  expect(jest.getTimerCount()).toBe(0);
});

describe("closeAfterTapGuard — kendini kapatan pencere", () => {
  it("KRİTİK: basıştan 500 ms sonra kapanır; kapanana dek geçen süre (sunucu yanıtı) düşülür", () => {
    const close = jest.fn();
    const pressedAt = Date.now();
    pass(200); // yanıt 200 ms sürdü
    closeAfterTapGuard(pressedAt, close);
    pass(299);
    expect(close).not.toHaveBeenCalled();
    pass(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("yanıt 500 ms'den uzun sürdüyse beklemeden kapanır; saat geri alınırsa en çok 500 ms bekler", () => {
    const close = jest.fn();
    const pressedAt = Date.now();
    pass(500);
    closeAfterTapGuard(pressedAt, close);
    expect(close).toHaveBeenCalledTimes(1);
    closeAfterTapGuard(Date.now() + 3_600_000, close);
    pass(500);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
