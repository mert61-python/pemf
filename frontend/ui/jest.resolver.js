// Author: mertaygn, cglrgrkn
/**
 * Web testleri (`@jest-environment jsdom`) web paketinin (Metro) yüklediği dosyaları yükler: uzantılar `.web`, `react-native` yerine react-native-web.
 * jest-expo'nun telefon ön ayarı her dosyayı `.ios` / `.native` ile çözüyordu; tarayıcıya hiç gitmeyen kod (react-native-svg'nin yerel girişi, Expo'nun
 * yerel küreselleri) web testinde açılıp düşüyordu. jsdom ortamı çözücüye `browser` koşulunu verir, ayrım odur; telefon testlerinin çözümlemesi aynen
 * kalır. Kapı: src/__tests__/webResolution.S245.*.
 */
const path = require("path");
const nativeResolver = require(require("jest-expo/jest-preset").resolver);

const reactNative = path.dirname(require.resolve("react-native")); // ön ayar `react-native` isteğini bu klasöre çevirir
// Expo CLI'ın web'deki takma adı (withMetroMultiPlatform); paket RN 0.87'den beri yok, react-native-svg 15.16 hâlâ istiyor
const webAliases = { [reactNative]: "react-native-web", [path.resolve("@react-native/assets-registry/registry")]: "react-native-web/asset-registry" };
const webExtensions = (extensions) => extensions.filter((e) => !e.startsWith(".native.")).map((e) => e.replace(/^\.ios\./, ".web."));

module.exports = (request, options) => {
  if (!options.conditions?.includes("browser")) return nativeResolver(request, options);
  return nativeResolver(webAliases[path.resolve(request)] ?? request, { ...options, extensions: webExtensions(options.extensions) });
};
