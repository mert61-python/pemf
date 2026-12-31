// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · HASTA GÜVENLİĞİ: sayfa kayarken ikinci parmağı yalnız Android tarafı görür (`OtherFingers.kt`; ekranda etkinlikten, açık pencerede pencerenin
 * kendi karşılığından). Davranışın kendisi `secondFingerStop.S245.fabric` ve `.modal.fabric`ta ölçülür; bu dosya iki ucun AYNI haberi konuştuğunu,
 * dokunuşun hiç tüketilmediğini ve dayandığımız React Native davranışını korur.
 */
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8").replace(/\r\n/g, "\n");
const APP = "android/app/src/main/java/com/pemf/vet/";
const RN = "node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/";
const fingers = read(`${APP}OtherFingers.kt`);
const body = /\n {2}fun tell\(event: MotionEvent, root: View\) \{\n([\s\S]*?)\n {2}\}\n/.exec(fingers)?.[1] ?? "";
const dispatchers = [read(`${APP}MainActivity.kt`), fingers].map((s) => /override fun dispatchTouchEvent\(event: MotionEvent\): Boolean \{\n([\s\S]*?)\n {2}\}\n/.exec(s)?.[1].trim().split(/\n\s*/));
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

it("KRİTİK: dokunuş ekranda da açık pencerede de tüketilmez ve değiştirilmez: önce söylenir, sonra olduğu gibi yoluna gider", () => {
  expect(dispatchers).toEqual([
    ["OtherFingers.tell(event, findViewById(android.R.id.content))", "return super.dispatchTouchEvent(event)"],
    ["OtherFingers.tell(event, root)", "return own.dispatchTouchEvent(event)"],
  ]);
  expect(body).not.toMatch(/\breturn\b|offsetLocation|setLocation|setAction|recycle/);
});

it("KRİTİK: dokunuş iki yolda da aynı saatle tanınır (`MotionEvent.eventTime`)", () => {
  expect(body).toContain('"at" to event.eventTime.toDouble()');
  expect(read(`${RN}uimanager/events/TouchEvent.kt`)).toContain("super.init(surfaceId, viewTag, motionEventToCopy.eventTime)");
  expect(read(`${RN}uimanager/events/TouchesHelper.kt`)).toContain("touch.putDouble(TIMESTAMP_KEY, event.timestampMs.toDouble())");
});

it("KRİTİK: her açık pencere gösterilir gösterilmez dinlenir; yer, pencerenin React Native kökünden sayılır", () => {
  expect(read(`${APP}MainApplication.kt`)).toContain("addReactInstanceEventListener(OtherFingers)");
  expect(fingers).toContain("override fun onReactContextInitialized(context: ReactContext) = context.addExtraWindowEventListener(this)");
  expect(fingers).toMatch(/override fun onExtraWindowCreate\(window: Window\) \{[\s\S]*?root !is RootView[\s\S]*?window\.callback = TellingCallback\(own, root\)\n {2}\}/);
  const modal = read(`${RN}views/modal/ReactModalHostView.kt`);
  expect(modal).toMatch(/newDialog\.show\(\)[\s\S]{0,200}onExtraWindowCreate\(window\)/);
  expect(modal).toMatch(/class DialogRootViewGroup[^{]*RootView \{/);
});
