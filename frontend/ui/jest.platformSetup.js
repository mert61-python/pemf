// Author: mertaygn, cglrgrkn
/* global __SETUP_FILES__ */
/**
 * Ortama uygun kurulum: web testleri (`@jest-environment jsdom`) jest-expo'nun WEB kurulumunu, ötekiler telefon kurulumunu koşar (liste: jest.preset.js).
 * Telefon kurulumu web testinde koşarsa sayfanın penceresini kendi sahteleriyle değiştirir ve tarayıcıya hiç gitmeyen modülleri yükler.
 */
const web = typeof document !== "undefined";
for (const file of __SETUP_FILES__[web ? "web" : "native"]) require(file);
if (web) {
  global.IS_REACT_ACT_ENVIRONMENT = true; // telefon kurulumunun da verdiği bayrak
  // `expo` web'de geliştirme sunucusuna soket açar (HMR, ileti kanalı). Yayın paketinde bu dosya boştur; testte de sunucu yok.
  jest.doMock("expo/src/async-require/setup", () => ({}));
  // jsdom medya sorgusu bilmez; her tarayıcıda vardır ve kitaplıklar yüklenirken okur (expo-haptics). Fareli bilgisayar: hiçbir sorgu tutmaz.
  window.matchMedia = (media) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} });
}
