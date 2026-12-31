// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · SEANS İZLEME (DA-30): Android arkadaki uygulamaya çizim karesi göndermeyince zamanlayıcılar duruyordu (telefonda ölçüldü). `FrameClock.kt` kare
 * gelmezse aynı çağrıyı ana iş parçacığının saatinden verir. Kotlin bu depoda koşulmaz: davranış, React Native'in kendi `ReactChoreographer`ıyla
 * masaüstünde ölçüldü. Bu dosya iki şeyi korur: saatin React Native'inkinden önce verilmesini ve dayandığımız React Native davranışını.
 */
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const APP = "android/app/src/main/java/com/pemf/vet/";
const RN = "node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/";
const clock = read(`${APP}FrameClock.kt`);
const body = (source: string, signature: string) => {
  const from = source.indexOf(signature);
  expect(from).toBeGreaterThan(-1);
  return source.slice(from, source.indexOf("\n  }\n", from));
};

it("KRİTİK: saat uygulama açılırken, React Native kurulmadan verilir", () => {
  const app = read(`${APP}MainApplication.kt`);
  expect(body(app, "override fun onCreate()")).toMatch(/\n {4}loadReactNative\(this\)\n {4}ReactChoreographer\.initialize\(FrameClock\)/);
  expect(app).toContain("override val reactHost: ReactHost by lazy {"); // React Native, ilk ekran açılınca kurulur
});

it("KRİTİK: React Native ilk verilen saati tutar ve zamanlayıcıları onunla yürütür", () => {
  expect(read(`${RN}modules/core/ReactChoreographer.kt`)).toMatch(/fun initialize\([^)]*\) \{\s*if \(choreographer == null\) \{/);
  expect(read(`${RN}runtime/ReactInstance.kt`)).toMatch(/JavaTimerManager\(\s*context,\s*jsTimerExecutor,\s*ReactChoreographer\.getInstance\(\)/);
  expect(read(`${RN}modules/core/JavaTimerManager.kt`)).toContain("if (isPaused.get() && !isRunningTasks.get())"); // izleme yokken arkada çalışmaz
});

it("KRİTİK: çağrı hem kareden hem ana iş parçacığının saatinden istenir; kaldırılınca ikisi de iptal olur", () => {
  const post = body(clock, "override fun postFrameCallback(");
  expect(post).toContain("frames.postFrameCallback(onFrame)");
  expect(post).toContain("handler.postDelayed(onTimeout, FALLBACK_MS)");
  const remove = body(clock, "override fun removeFrameCallback(");
  for (const s of ["waiting = null", "frames.removeFrameCallback(onFrame)", "handler.removeCallbacks(onTimeout)"]) expect(remove).toContain(s);
  expect(clock.match(/@Synchronized\n {2}override fun (post|remove)FrameCallback/g)).toHaveLength(2);
});

it("KRİTİK: ilk gelen ötekini iptal eder; çağrı kilit dışında, React Native'in saatiyle yapılır", () => {
  expect(body(clock, "private fun deliver(")).toMatch(/synchronized\(this\) \{ waiting\?\.also \{ removeFrameCallback\(it\) \} \}\n {4}callback\?\.doFrame\(frameTimeNanos\)$/);
  expect(clock).toContain("Runnable { deliver(System.nanoTime()) }");
  const ms = Number(/FALLBACK_MS = (\d+)L/.exec(clock)?.[1]);
  expect(ms).toBeGreaterThanOrEqual(100); // ekrandaki kareden çok uzun: önde yedek çalışmaz
  expect(ms).toBeLessThanOrEqual(1000);
});
