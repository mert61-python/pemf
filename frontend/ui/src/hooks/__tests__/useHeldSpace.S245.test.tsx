// Author: mertaygn, cglrgrkn
/** 2.4.5 (3. adım) — kapatılan satırın yeri: seans başlayınca seans kartıyla birlikte BİR KARE bile çizilmez, seans bitince geri gelmez. */
import { act, renderHook } from "@testing-library/react-native";
import { useHeldSpace } from "@/hooks/useHeldSpace";

it("KRİTİK: ✕'te ölçülen yer tutulur; `release` olan ilk çizimde bile yoktur ve geri gelmez", () => {
  const drawn: [boolean, boolean][] = [];
  const h = renderHook(({ release }: { release: boolean }) => {
    const held = useHeldSpace(release);
    drawn.push([release, held.space !== null]);
    return held;
  }, { initialProps: { release: false } });
  act(() => h.result.current.hold());
  expect(h.result.current.space).toBeNull(); // ölçülmemiş satırın yeri tutulmaz
  act(() => { h.result.current.measure({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 64 } } } as never); h.result.current.hold(); });
  expect(drawn.at(-1)).toEqual([false, true]);
  h.rerender({ release: true });
  expect(drawn.filter(([release, space]) => release && space)).toEqual([]);
  h.rerender({ release: false });
  expect(h.result.current.space).toBeNull();
});

it("kapatılan satırın yerine gelen yeni satır kendiliğinden giderse eski boşluk geri gelmez", () => {
  const h = renderHook(() => useHeldSpace(false));
  const olc = (height: number) => h.result.current.measure({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } } as never);
  act(() => olc(64));
  act(() => h.result.current.hold());
  expect(h.result.current.space).not.toBeNull();
  act(() => olc(40)); // yeni satır çizildi; ✕'e basılmadan gider
  expect(h.result.current.space).toBeNull();
});
