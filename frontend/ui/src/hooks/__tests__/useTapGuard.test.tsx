// Author: mertaygn, cglrgrkn
/** BG92 — çift basışın ikincisini yutan süre: `hold()` ile başlar, sürerken yeniden başlatılırsa uzar, ekran sökülünce zamanlayıcı kalmaz. */
import { act, renderHook } from "@testing-library/react-native";
import { TAP_GUARD_MS, useTapGuard } from "@/hooks/useTapGuard";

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
