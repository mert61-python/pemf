// Author: mertaygn, cglrgrkn
// jest-expo'nun telefon ön ayarı + web testleri (`@jest-environment jsdom`) için aynı paketin web kurulumu ve web uzantıları. Telefon testlerinin
// kurulumu ve çözümlemesi aynen kalır. (Ayrı bir jest «project»i açılmadı: hangi dosyanın web olduğu dosyanın kendi başlığında yazıyor.)
const nativePreset = require("jest-expo/jest-preset");
const webPreset = require("jest-expo/web/jest-preset");

module.exports = {
  ...nativePreset,
  resolver: require.resolve("./jest.resolver.js"),
  globals: { __SETUP_FILES__: { native: nativePreset.setupFiles, web: webPreset.setupFiles } },
  setupFiles: [require.resolve("./jest.platformSetup.js")],
};
