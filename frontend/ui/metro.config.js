const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Web platformu (expo-sqlite vb. kutuphaneler) icin .wasm dosyalarinin islenmesine izin ver
config.resolver.assetExts.push('wasm');

// HASTA GÜVENLİĞİ: dokunuş ayarı React Native kurulmadan ÖNCE verilmeli (neden: dosyanın başında). Web paketinde bu dosya yoktur, sıra değişmez.
const runFirst = config.serializer.getModulesRunBeforeMainModule;
config.serializer.getModulesRunBeforeMainModule = (entry) => [require.resolve('./src/touchDispatch.native.ts'), ...runFirst(entry)];

module.exports = config;
