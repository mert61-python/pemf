/** DA-48 — dosya açma modülünün JavaScript yüzü: modül yoksa (web, iOS, eski APK) fırlatmaz, `false` döner; varsa çağrı aynen iletilir. */
type Mod = typeof import("../index");

function load(os: string, native: unknown): Mod {
  let m: Mod | undefined;
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({ Platform: { OS: os } }));
    jest.doMock("expo-modules-core", () => ({ requireOptionalNativeModule: jest.fn((name: string) => (name === "FileOpener" ? native : null)) }));
    m = require("../index");
  });
  jest.dontMock("react-native");
  jest.dontMock("expo-modules-core");
  return m!;
}

it.each([["ios", { open: jest.fn() }], ["web", { open: jest.fn() }], ["android", null]])("modül yoksa açılamaz (%s)", async (os, native) => {
  const m = load(os, native);
  expect(m.canOpenFiles()).toBe(false);
  await expect(m.openFile("content://a", "application/pdf")).resolves.toBe(false);
});

it("Android'de adres ve tür aynen iletilir; açan uygulama yoksa false", async () => {
  const open = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const m = load("android", { open });
  expect(m.canOpenFiles()).toBe(true);
  await expect(m.openFile("content://a", "application/pdf")).resolves.toBe(true);
  expect(open).toHaveBeenCalledWith("content://a", "application/pdf");
  await expect(m.openFile("content://a", "application/pdf")).resolves.toBe(false);
});

it("yerel çağrı atarsa false döner", async () => {
  const m = load("android", { open: jest.fn().mockRejectedValue(new Error("SecurityException")) });
  await expect(m.openFile("content://a", "application/pdf")).resolves.toBe(false);
});
