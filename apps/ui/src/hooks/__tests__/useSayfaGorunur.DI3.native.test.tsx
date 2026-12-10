// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98) — `useSayfaGorunur` MOBİL: uygulama arka plana / geçişe düşünce görünmez (ikiz kamera akışı durur), öne gelince görünür;
 * abonelik ayrılınca bırakılır.
 */
import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";

it("DI3 native: AppState arka plan / geçiş → görünmez, active → görünür; bırakılır", () => {
  let dinleyici: (s: string) => void = () => {};
  const kaldir = jest.fn();
  const ekle = jest.spyOn(AppState, "addEventListener").mockImplementation(((_t: string, f: (s: string) => void) => {
    dinleyici = f;
    return { remove: kaldir };
  }) as never);
  const once = AppState.currentState;
  (AppState as { currentState: string }).currentState = "background";
  const a = renderHook(() => useSayfaGorunur());
  expect(a.result.current).toBe(false);
  a.unmount();
  (AppState as { currentState: string }).currentState = "active";
  const { result, unmount } = renderHook(() => useSayfaGorunur());
  expect(result.current).toBe(true);
  act(() => dinleyici("inactive"));
  expect(result.current).toBe(false);
  act(() => dinleyici("active"));
  expect(result.current).toBe(true);
  act(() => dinleyici("background"));
  expect(result.current).toBe(false);
  unmount();
  expect(kaldir).toHaveBeenCalledTimes(2);
  expect(ekle).toHaveBeenCalledWith("change", expect.any(Function));
  (AppState as { currentState: string }).currentState = once;
  ekle.mockRestore();
});
