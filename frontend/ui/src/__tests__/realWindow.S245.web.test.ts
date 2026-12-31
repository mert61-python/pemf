/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Web testleri jsdom'un GERÇEK penceresinde koşar (`jest.window.js`). Pencere sahtesiyle değişseydi web testleri sahte yeşil olurdu.
 */
import { readFileSync } from "node:fs";

const code = readFileSync(`${process.cwd()}/jest.window.js`, "utf8");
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

it("KRİTİK: React Native'in kurulumu tamamlandı ve `Object.defineProperties` özgün", () => {
  expect((globalThis as { __DEV__?: boolean }).__DEV__).toBe(true);
  expect(native(Object.defineProperties)).toBe(true);
});

/** Ön kurulum, verilen küreselle ayrı bir `Object` üzerinde koşar. */
function run(target: object) {
  const O = { defineProperties: Object.defineProperties, getOwnPropertyDescriptor: Object.getOwnPropertyDescriptor };
  new Function("global", "Object", code)(target, O);
  return O;
}

it("değiştirilemeyen `window` kalır, aynı çağrıdaki öteki özellikler kurulur; sonra işlev özgündür", () => {
  const g: Record<string, unknown> = {};
  Object.defineProperty(g, "window", { get: () => g, configurable: false, enumerable: true });
  const before = Object.getOwnPropertyDescriptor(g, "window");
  const O = run(g);
  const other = O.defineProperties({}, { window: { value: 1, enumerable: true } });
  expect(other).toEqual({ window: 1 });
  O.defineProperties(g, { a: { value: 1, enumerable: true } });
  O.defineProperties(g, { b: { value: 2, enumerable: true }, window: { value: g, configurable: true } });
  expect([g.a, g.b, g.window === g]).toEqual([1, 2, true]);
  expect(Object.getOwnPropertyDescriptor(g, "window")).toEqual(before);
  expect(O.defineProperties).toBe(Object.defineProperties);
});

it("KARŞIT: başka bir değer verilirse hata AYNEN çıkar; değiştirilebilen ve hiç olmayan `window`a dokunulmaz", () => {
  const g: Record<string, unknown> = {};
  Object.defineProperty(g, "window", { get: () => g, configurable: false });
  expect(() => run(g).defineProperties(g, { window: { value: {} } })).toThrow("Cannot redefine property: window");
  expect(run({ window: 1 }).defineProperties).toBe(Object.defineProperties);
  expect(run({}).defineProperties).toBe(Object.defineProperties);
});
