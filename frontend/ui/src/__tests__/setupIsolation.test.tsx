// Author: mertaygn, cglrgrkn
/**
 * `jest.setup.ts`in yalıtımı (Y847): her test, dosyadaki öteki testin bıraktığından bağımsız başlar. Her testten SONRA ortalık bilerek bozulur;
 * hangisi önce koşarsa koşsun ikincisi bozulmuş hâli görmemelidir.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { renderHook } from "@testing-library/react-native";
import { markWindowPress, screenJustChanged, useHeldAfterPress, useMarkOnClose, windowJustClosed } from "@/hooks/useTapGuard";

const called = jest.fn();
const clean = async () => {
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
  await AsyncStorage.setItem("anahtar", "değer");
  expect(await AsyncStorage.getItem("anahtar")).toBe("değer"); // sahtenin uygulaması yerinde
  expect([screenJustChanged(), windowJustClosed()]).toEqual([false, false]);
  const held = renderHook(({ v }: { v: string | null }) => useHeldAfterPress(v), { initialProps: { v: "pencere" as string | null } });
  held.rerender({ v: null });
  expect(held.result.current).toBeNull(); // önceki testin basışı bu testin penceresini açık tutmaz
  expect(called).not.toHaveBeenCalled();
  expect(expect.getState().isExpectingAssertions).toBe(true); // iddiasız biten test kırmızı olur
};
afterEach(async () => {
  called();
  await AsyncStorage.setItem("önceki", "testten");
  const window = renderHook(() => useMarkOnClose(true));
  window.unmount();
  markWindowPress();
  for (const method of ["getItem", "setItem", "getAllKeys", "clear"] as const) jest.spyOn(AsyncStorage, method).mockRestore();
  expect([screenJustChanged(), windowJustClosed(), await AsyncStorage.getItem("önceki")]).toEqual([true, true, undefined]); // gerçekten bozuldu
});

it("KRİTİK: temiz başlar (1)", clean);
it("KRİTİK: temiz başlar (2)", clean);
