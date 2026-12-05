// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98) — `useSayfaGorunur` WEB: sekme gizlenince (`document.visibilityState` "hidden") görünmez, dönünce görünür; dinleyici
 * bırakılır. Belge nesnesi yoksa (test / sunucu tarafı) görünür sayılır ve dinleyici kurulmaz.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

import { act, renderHook } from "@testing-library/react-native";
import { useSayfaGorunur } from "@/hooks/useSayfaGorunur";

type Belge = { visibilityState: string; addEventListener: jest.Mock; removeEventListener: jest.Mock };
const g = globalThis as unknown as { document?: Belge };

afterEach(() => {
  delete g.document;
});

it("DI3 web: belge yoksa görünür, dinleyici yok", () => {
  delete g.document;
  const { result, unmount } = renderHook(() => useSayfaGorunur());
  expect(result.current).toBe(true);
  unmount();
});

it("DI3 web: visibilitychange ile gizli / görünür; ayrılınca dinleyici kalkar", () => {
  let dinleyici: () => void = () => {};
  const belge: Belge = {
    visibilityState: "hidden",
    addEventListener: jest.fn((_t: string, f: () => void) => {
      dinleyici = f;
    }),
    removeEventListener: jest.fn(),
  };
  g.document = belge;
  const { result, unmount } = renderHook(() => useSayfaGorunur());
  expect(result.current).toBe(false);
  belge.visibilityState = "visible";
  act(() => dinleyici());
  expect(result.current).toBe(true);
  belge.visibilityState = "hidden";
  act(() => dinleyici());
  expect(result.current).toBe(false);
  unmount();
  expect(belge.addEventListener).toHaveBeenCalledWith("visibilitychange", dinleyici);
  expect(belge.removeEventListener).toHaveBeenCalledWith("visibilitychange", dinleyici);
});
