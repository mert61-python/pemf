// Author: mertaygn, cglrgrkn
/** 2.4.5 (Expo 58): dokunuş ayarı verilir, React Native'den ÖNCE çalışır; verilemezse uygulama yine açılır. Davranış: `touchDispatch.S245.fabric.test.tsx`. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const UI = path.resolve(__dirname, "../..");
const FLAGS = "../../node_modules/react-native/src/private/featureflags/ReactNativeFeatureFlags";
const load = (override: jest.Mock) => {
  jest.resetModules();
  jest.doMock(FLAGS, () => ({ override }));
  require("../touchDispatch.native");
};

it("KRİTİK: yeni dağıtım kapatılır", () => {
  const override = jest.fn();
  load(override);
  expect(override).toHaveBeenCalledTimes(1);
  expect(override.mock.calls[0][0].enableNativeEventTargetEventDispatching()).toBe(false);
});

it("KRİTİK: ayar geç kalırsa açılış ÇÖKMEZ, günlüğe yazılır", () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  load(jest.fn(() => { throw new Error("Feature flags were accessed before being overridden"); }));
  expect(log).toHaveBeenCalledTimes(1);
  log.mockRestore();
});

it("KRİTİK SIRA: paketleyici bu dosyayı en başta çalıştırır, varsayılan sıra ardından aynen gelir; dosya uygulamanın içindedir", () => {
  // Paketleyici ayarı jest'in dönüştürücüsünden değil, gerçek Node'dan okunur.
  const read = `const order = (c) => c.serializer.getModulesRunBeforeMainModule("index.js");
    console.log(JSON.stringify([order(require("./metro.config.js")), order(require("expo/metro-config").getDefaultConfig(process.cwd()))]));`;
  const out = execFileSync(process.execPath, ["-e", read], { cwd: UI, encoding: "utf8", windowsHide: true });
  const [[first, ...rest], standard] = JSON.parse(out.trim().split("\n").pop()!) as string[][];
  expect(first).toBe(path.join(UI, "src", "touchDispatch.native.ts"));
  expect(standard.length).toBeGreaterThan(0);
  expect(rest).toEqual(standard);
  expect(fs.readFileSync(path.join(UI, "app", "_layout.tsx"), "utf8")).toMatch(/^import "@\/touchDispatch";\r?$/m);
});
