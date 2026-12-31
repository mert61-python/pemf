// Author: mertaygn, cglrgrkn
// S245 — karşıt: telefon testleri telefon dosyalarını yüklemeye devam eder (web kuralı yalnız jsdom'da; bkz. webResolution.S245.web.test.ts).
const nameOf = (file: string) => file.split(/[\\/]/).pop();

it("telefon testinde yerel dosyalar yüklenir", () => {
  expect(nameOf(require.resolve("react-native-svg/src/ReactNativeSVG"))).toBe("ReactNativeSVG.ts");
  expect(nameOf(require.resolve("../components/ui/TopLayer"))).toBe("TopLayer.tsx");
  expect(nameOf(require.resolve("../touchDispatch"))).toBe("touchDispatch.native.ts");
  expect(Object.getOwnPropertyDescriptor(globalThis, "TextEncoderStream")?.get).toBeDefined();
});

describe("KRİTİK: çözücü telefon testinde hiçbir çözümlemeyi değiştirmez", () => {
  type Resolver = (request: string, options: object) => unknown;
  const preset = jest.fn<unknown, [string, object]>((request) => `çözüldü: ${request}`);
  const registry = `${process.cwd()}/@react-native/assets-registry/registry`;
  const requests = ["react-native", nameOfFolder(require.resolve("react-native")), registry, "@react-native/assets-registry/registry", "react-native-svg", "./x"];
  let resolve: Resolver;

  beforeAll(() => {
    jest.isolateModules(() => {
      jest.doMock(require("jest-expo/jest-preset").resolver, () => preset);
      resolve = require("../../jest.resolver.js");
    });
  });

  it.each([[["require", "default", "react-native"]], [[]], [undefined]])("koşullar %j: istek de ayar da ön ayarın çözücüsüne aynen gider", (conditions) => {
    for (const request of requests) {
      const options = Object.freeze({ basedir: "/x", extensions: Object.freeze([".ios.ts", ".native.ts", ".ts"]), conditions });
      expect(resolve(request, options)).toBe(`çözüldü: ${request}`);
      expect(preset.mock.lastCall![0]).toBe(request);
      expect(preset.mock.lastCall![1]).toBe(options);
    }
  });

  it("KARŞIT: aynı istekler web testinde (`browser`) web eşine çevrilir", () => {
    const options = { extensions: [".ios.ts", ".native.ts", ".ts"], conditions: ["browser"] };
    expect(resolve(requests[1], options)).toBe("çözüldü: react-native-web");
    expect(resolve(registry, options)).toBe("çözüldü: react-native-web/asset-registry");
    expect(preset.mock.lastCall![1]).toEqual({ ...options, extensions: [".web.ts", ".ts"] });
  });
});

function nameOfFolder(file: string) {
  return file.replace(/[\\/][^\\/]+$/, "");
}
