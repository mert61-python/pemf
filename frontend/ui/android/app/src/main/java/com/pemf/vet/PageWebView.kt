package com.pemf.vet

import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManager
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewWrapper

/**
 * SİMÜLASYON sayfası uygulamanın sayfasında tam boyuyla durur, kendisi kaymaz. Android ekranın altındaki payı (gezinme çubuğu, klavye) WebView'a da
 * bildirir; pencereden uzun WebView görünen alanını o kadar kısa sanır (2552 yerine 673 ölçüldü, Android 17) ve odaklanan alana kendi İÇİNDE kayar: klavye
 * kapanınca da geri gelmez, sayfanın üstüne (menü, 3B kedi) ulaşılamazdı. Bu payı zaten uygulamanın kabuğu verir → WebView'a verilmez.
 */
class PageWebViewManager : RNCWebViewManager() {
  override fun createViewInstance(context: ThemedReactContext): RNCWebViewWrapper = super.createViewInstance(context).also {
    ViewCompat.setOnApplyWindowInsetsListener(it) { _, _ -> WindowInsetsCompat.CONSUMED }
  }
}

/** `RNCWebView` adını paketin kendisinden SONRA kaydeder: React Native aynı adın sonuncusunu kullanır. */
class PageWebViewPackage : ReactPackage {
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<in Nothing, in Nothing>> = listOf(PageWebViewManager())
}
