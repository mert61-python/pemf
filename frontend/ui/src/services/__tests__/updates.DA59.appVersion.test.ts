// Author: mertaygn, cglrgrkn
/** DA-59 (BG30): "0.0.0" is the fallback for an unreadable version — it must never be shown as the app's version. */
const load = (constants: unknown): string => {
  let version = "";
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => constants);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    version = require("@/services/updates").appVersion();
  });
  return version;
};

it.each([
  ["app.json'daki sürüm", { default: { expoConfig: { version: "2.4.4" } } }, "2.4.4"],
  ["sürüm okunamadı", { default: {} }, ""],
])("%s", (_name, constants, expected) => {
  expect(load(constants)).toBe(expected);
});
