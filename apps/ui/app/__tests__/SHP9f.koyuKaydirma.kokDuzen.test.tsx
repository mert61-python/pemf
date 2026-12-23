/**
 * SHP-9 (f) çalışma anı kolu — web'de kök düzen yüklenirken belge kökü `color-scheme: dark` alır (geliştirme sunucusu ve dışa aktarma
 * betiğinden geçmeyen her yol için; kaydırma çubuğu / yerli denetimler koyu). Native'de belge YOK → dokunulmaz, çökmez.
 * Platform.OS modül YÜKLENİRKEN okunduğu için her kip izole yüklenir (KP3-RootLayout kalıbı).
 */
import React from "react";

function yukle(os: string) {
  jest.isolateModules(() => {
    jest.doMock("react", () => React);
    jest.doMock("react-native", () => {
      const RN = jest.requireActual("react-native");
      RN.Platform.OS = os;
      return RN;
    });
    jest.doMock("@/theme/fonts", () => ({ useFonts: () => [true], INTER_FONTS: {}, applyGlobalInter: jest.fn() }));
    jest.doMock("expo-router", () => ({ Stack: () => null }));
    jest.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
    jest.doMock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
    jest.doMock("@/components/domain/MobileUpdateGate", () => ({ MobileUpdateGate: ({ children }: { children: unknown }) => children }));
    require("../_layout");
  });
}

const g = globalThis as unknown as { document?: { documentElement?: { style: Record<string, string> } } };
afterEach(() => {
  delete g.document;
});

it("KRITIK SHP-9 f: web — belge kökü color-scheme: dark", () => {
  g.document = { documentElement: { style: {} } };
  yukle("web");
  expect(g.document.documentElement!.style.colorScheme).toBe("dark");
});

it("KARŞIT SHP-9 f: native — belge yok, kök düzen yine yüklenir (çökme yok)", () => {
  expect(() => yukle("android")).not.toThrow();
  g.document = { documentElement: { style: {} } };
  yukle("ios");
  expect(g.document.documentElement!.style.colorScheme).toBeUndefined(); // native'de belgeye dokunulmaz
});
