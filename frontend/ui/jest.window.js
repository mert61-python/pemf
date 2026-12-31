// Author: mertaygn, cglrgrkn
/**
 * Web testlerinin (`@jest-environment jsdom`) ön kurulumu; ön ayarın kurulum dosyalarından ÖNCE koşar (jest.preset.js).
 * jsdom 26 (jest 30) `window`u tarayıcıdaki gibi değiştirilemez yapar. React Native'in kurulumu (`@react-native/jest-preset/jest/setup.js`) ise
 * tek çağrıda, ötekilerle birlikte `window`u da kendisine eşitler → "Cannot redefine property: window", dosya hiç başlamaz.
 * O çağrıdan YALNIZ `window` çıkarılır: istenen değer zaten jsdom'un gerçek penceresidir, pencere sahtesiyle değişmez. Ardından `Object.defineProperties`
 * özgün hâline döner. Kapı: src/__tests__/realWindow.S245.web.test.ts.
 */
const own = Object.getOwnPropertyDescriptor(global, "window");
if (own && !own.configurable) {
  const { defineProperties } = Object;
  Object.defineProperties = (target, props) => {
    if (target !== global || props.window?.value !== global) return defineProperties(target, props);
    Object.defineProperties = defineProperties;
    const { window: _same, ...rest } = props;
    return defineProperties(target, rest);
  };
}
