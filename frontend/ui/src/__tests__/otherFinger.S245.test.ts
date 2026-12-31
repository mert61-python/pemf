// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · HASTA GÜVENLİĞİ: sayfa kayarken ikinci parmağı yalnız etkinlik görür (`MainActivity.dispatchTouchEvent`). Davranışın kendisi
 * `secondFingerStop.S245.fabric`ta ölçülür; bu dosya iki ucun AYNI haberi konuştuğunu ve dokunuşun hiç tüketilmediğini korur (telefonda denendi).
 */
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8").replace(/\r\n/g, "\n");
const activity = read("android/app/src/main/java/com/pemf/vet/MainActivity.kt");
const body = /override fun dispatchTouchEvent\(event: MotionEvent\): Boolean \{\n([\s\S]*?)\n {2}\}\n/.exec(activity)?.[1] ?? "";
const listener = read("src/components/ui/secondFingerStop.ts");

it("KRİTİK: etkinlik haberi, dinleyicinin beklediği adla ve alanlarla verir", () => {
  const event = /addListener\("([^"]+)", \(\{ ([^}]+) \}: OtherFinger\)/.exec(listener)!;
  expect(body).toContain(`emitDeviceEvent("${event[1]}", `);
  expect(Array.from(body.matchAll(/"(\w+)" to /g), (m) => m[1]).sort()).toEqual(event[2].split(", ").sort());
});

it("KRİTİK: öteki parmağın inişi ve kalkışı, son kalkan parmak dahil, söylenir; ilk parmağın inişi söylenmez", () => {
  expect(Array.from(new Set(body.match(/MotionEvent\.ACTION_\w+/g))).sort()).toEqual(["MotionEvent.ACTION_POINTER_DOWN", "MotionEvent.ACTION_POINTER_UP", "MotionEvent.ACTION_UP"]);
  expect(body).toMatch(/val down = event\.actionMasked == MotionEvent\.ACTION_POINTER_DOWN\n/);
});

it("KRİTİK: dokunuş tüketilmez ve değiştirilmez: tek çıkış, olayın kendisi, koşulsuz", () => {
  expect(body.match(/\breturn\b/g)).toHaveLength(1);
  expect(body.endsWith("\n    return super.dispatchTouchEvent(event)")).toBe(true);
  expect(body).not.toMatch(/offsetLocation|setLocation|setAction|recycle/);
});
