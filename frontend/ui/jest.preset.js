// Author: mertaygn, cglrgrkn
// jest-expo'nun ön ayarı; tek fark: `jest.window.js` onun kurulum dosyalarından ÖNCE koşar. (jest.config.js'teki `setupFiles` hep SONRA koşar.)
const expoPreset = require("jest-expo/jest-preset");

module.exports = { ...expoPreset, setupFiles: [require.resolve("./jest.window.js"), ...expoPreset.setupFiles] };
