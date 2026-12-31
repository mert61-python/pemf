// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Telefon derlemesi (Windows): Expo 58 nesne yolu sınırını 1024'e çıkarınca CMake uzun yolları kısaltmıyor, ninja 260 karakterde
 * "mkdir … No such file or directory" ile düşüyordu. `android/gradle.properties` Expo'nun kendi anahtarıyla CMake'in sınırını geri verir.
 */
import { readFileSync } from "node:fs";

const root = process.cwd();
const plugin = readFileSync(`${root}/node_modules/expo-modules-autolinking/android/expo-gradle-plugin/expo-autolinking-plugin/src/main/kotlin/expo/modules/plugin/ExpoRootProjectPlugin.kt`, "utf8");
const properties = readFileSync(`${root}/android/gradle.properties`, "utf8");

it("KRİTİK: uzun nesne yolları kısaltılır (Expo'nun 1024 sınırı kapalı)", () => {
  const name = /CMAKE_OBJECT_PATH_MAX_PROPERTY = "([^"]+)"/.exec(plugin)?.[1];
  expect(name).toBeTruthy(); // Expo anahtarın adını değiştirirse ayar sessizce etkisiz kalırdı
  const values = properties.split(/\r?\n/).filter((line) => line.startsWith(`${name}=`)).map((line) => line.slice(name!.length + 1).trim());
  expect(values).toEqual(["0"]);
  expect(plugin).toMatch(/if \(value == 0\) \{\s+return null/);
});
