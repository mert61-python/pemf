// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Android: uygulama ÖNDEYKEN yazı boyu değişince iki / üç satır kararları anında yenilenir. React Native 0.88 yeni oranı yalnız uygulama öne
 * gelince söylüyor (#60497); `MainActivity.onConfigurationChanged` aynı denetimi o an ister. Kotlin burada koşmaz: bu dosya haberi verenin dayandığı
 * React Native davranışını ve haber gelince düğmenin yeniden çizildiğini korur.
 */
import { readFileSync } from "node:fs";
import React from "react";
import { DeviceEventEmitter, Text } from "react-native";
import { act, create } from "react-test-renderer";
import { Button } from "@/components/ui/Button";

const read = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const activity = read("android/app/src/main/java/com/pemf/vet/MainActivity.kt");
const deviceInfo = read("node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/deviceinfo/DeviceInfoModule.kt");

it("KRİTİK: yapılandırma değişince React Native'in kendi yazı boyu denetimi o an istenir", () => {
  expect(activity).toMatch(/override fun onConfigurationChanged\(newConfig: Configuration\) \{\n {4}super\.onConfigurationChanged\(newConfig\)\n {4}\(reactHost\?\.currentReactContext\?\.getNativeModule\("DeviceInfo"\) as\? LifecycleEventListener\)\?\.onHostResume\(\)\n {2}\}/);
});

it("KRİTİK: o denetim yalnız oran değiştiyse yeni ölçüleri JavaScript'e yollar", () => {
  expect(deviceInfo).toMatch(/NativeDeviceInfoSpec\(reactContext\), LifecycleEventListener \{/);
  expect(deviceInfo).toMatch(/override fun onHostResume\(\) \{\s*val newFontScale = [^\n]*fontScale\n\s*if \(newFontScale != null && newFontScale != fontScale\) \{\s*fontScale = newFontScale\s*emitUpdateDimensionsEvent\(\)/);
  expect(read("node_modules/react-native/src/private/specs_DEPRECATED/modules/NativeDeviceInfo.js")).toContain("'DeviceInfo'");
});

it("KRİTİK: haber gelince düğmenin satır sınırı uygulama kapatılıp açılmadan değişir", () => {
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<Button label="Bütün bobinleri durdur" onPress={() => undefined} />); });
  const lines = () => tree.root.findByType(Text).props.numberOfLines;
  const tell = (fontScale: number) => act(() => {
    const metrics = { width: 720, height: 1600, scale: 2, fontScale, densityDpi: 320 };
    DeviceEventEmitter.emit("didUpdateDimensions", { windowPhysicalPixels: metrics, screenPhysicalPixels: metrics });
  });
  tell(1);
  expect(lines()).toBe(2);
  tell(2);
  expect(lines()).toBe(3);
  tell(1);
  expect(lines()).toBe(2);
  act(() => tree.unmount());
});
