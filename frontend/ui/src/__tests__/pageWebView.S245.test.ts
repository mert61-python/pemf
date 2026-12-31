// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · SİMÜLASYON (telefonda ölçüldü, Android 17): Android ekranın alt payını ve klavyeyi WebView'a da bildirir; pencereden uzun sayfa görünen alanını
 * o kadar kısa sanıp kendi içinde kayıyor, menüsüne ve 3B kediye ulaşılamıyordu. `PageWebView.kt` bu payı WebView'a vermez. Kotlin bu depoda koşulmaz:
 * dosya, kendi yöneticimizin gerçekten kullanıldığı düzeni ve dayandığımız paket davranışını korur.
 */
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(`${process.cwd()}/${f}`, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const APP = "android/app/src/main/java/com/pemf/vet/";
const WEBVIEW = "node_modules/react-native-webview/android/src/";

it("KRİTİK: WebView'ın kabına pencere payı ulaşmaz", () => {
  const source = read(`${APP}PageWebView.kt`);
  expect(source).toMatch(/class PageWebViewManager : RNCWebViewManager\(\) \{\s*override fun createViewInstance\(/);
  expect(source).toMatch(/setOnApplyWindowInsetsListener\(it\) \{ _, _ -> WindowInsetsCompat\.CONSUMED \}/);
  expect(read(`${WEBVIEW}main/java/com/reactnativecommunity/webview/RNCWebViewWrapper.kt`)).toMatch(/: FrameLayout\(context\) \{[\s\S]*addView\(webView\)/);
});

it("KRİTİK: yöneticimiz paketinkinden sonra kaydedilir; React Native aynı adın sonuncusunu kullanır", () => {
  expect(read(`${APP}MainApplication.kt`)).toMatch(/PackageList\(this\)\.packages\.apply \{\s*add\(PageWebViewPackage\(\)\)/);
  expect(read(`${WEBVIEW}newarch/com/reactnativecommunity/webview/RNCWebViewManager.java`)).toMatch(/String getName\(\) \{\s*return RNCWebViewManagerImpl\.NAME;/);
  expect(read(`${WEBVIEW}main/java/com/reactnativecommunity/webview/RNCWebViewPackage.java`)).toMatch(/class RNCWebViewPackage extends TurboReactPackage \{/); // istek üzerine veren (`ViewManagerOnDemandReactPackage`) olsa önce o seçilirdi
  expect(read("node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/runtime/ReactInstance.kt")).toMatch(
    /for \(reactPackage in reactPackages\) \{\s*if \(reactPackage is ViewManagerOnDemandReactPackage\) \{\s*continue\s*\}[\s\S]{0,300}viewManagerMap\[viewManager\.name\] = viewManager/,
  );
});
