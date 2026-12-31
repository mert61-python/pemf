/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
// S245 — web testi, tarayıcı paketinin (Metro) yüklediği dosyaları ölçer (`jest.resolver.js`). Telefon dosyaları web'de açılmaz: react-native-svg 15.16'nın
// yerel girişi `codegenNativeComponent` ister (react-native-web'de yok), Expo 58'in yerel kurulumu pencereye tembel küreseller koyar.
const nameOf = (file: string) => file.split(/[\\/]/).pop();

it("KRİTİK: kitaplığın ve kendi dosyamızın web eşi yüklenir", () => {
  expect(nameOf(require.resolve("react-native-svg/src/ReactNativeSVG"))).toBe("ReactNativeSVG.web.ts");
  expect(nameOf(require.resolve("../components/ui/TopLayer"))).toBe("TopLayer.web.tsx");
});

it("telefon dosyası web'de yüklenmez, pencereye Expo'nun tembel küreselleri konmaz", () => {
  expect(nameOf(require.resolve("../touchDispatch"))).toBe("touchDispatch.ts");
  expect(Object.getOwnPropertyDescriptor(window, "TextEncoderStream")?.get).toBeUndefined();
});

it("KRİTİK: `react-native` = react-native-web; ikon kitaplığı onunla açılır", () => {
  expect(require("react-native")).toBe(require("react-native-web"));
  expect(require("lucide-react-native").Square).toBeTruthy();
});
