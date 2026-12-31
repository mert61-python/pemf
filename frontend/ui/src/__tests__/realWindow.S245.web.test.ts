/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Web testleri jsdom'un GERÇEK penceresinde koşar (`jest.platformSetup.js`). Pencere sahtesiyle değişseydi web testleri sahte yeşil olurdu.
 */
const native = (f: unknown) => /\[native code\]/.test(Function.prototype.toString.call(f));

it("KRİTİK: `window` jsdom'un kendi penceresidir: belge, konum, olay ve saklama ona bağlı", () => {
  expect(window).toBe(globalThis);
  expect(document.defaultView).toBe(window);
  expect(window.location.href).toBe("http://localhost/");
  expect(Object.prototype.toString.call(window)).toBe("[object Window]");
  const got: unknown[] = [];
  window.addEventListener("resize", (e) => got.push(e.target));
  window.dispatchEvent(new Event("resize"));
  expect(got).toEqual([window]);
  document.body.innerHTML = "<button>Dur</button>";
  document.querySelector("button")!.addEventListener("click", (e) => got.push(e.view));
  document.querySelector("button")!.click();
  expect(got).toHaveLength(2);
  expect(got[1]).toBe(window);
});

it("web kurulumu tamamlandı: geliştirme ve `act` bayrakları açık, medya sorgusu var, `Object.defineProperties` özgün", () => {
  const flags = globalThis as { __DEV__?: boolean; IS_REACT_ACT_ENVIRONMENT?: boolean };
  expect([flags.__DEV__, flags.IS_REACT_ACT_ENVIRONMENT]).toEqual([true, true]);
  expect(window.matchMedia("(pointer: coarse)")).toMatchObject({ matches: false, media: "(pointer: coarse)" });
  expect(native(Object.defineProperties)).toBe(true);
});
