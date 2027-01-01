package com.pemf.vet

import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.views.modal.ReactModalHostView
import com.swmansion.rnscreens.Screen

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  /**
   * Uygulama ÖNDEYKEN yazı boyu değişince JavaScript yeni oranı hemen öğrensin («büyük yazıda üç satır» gibi kararlar ona dayanır). React Native 0.88
   * bunu yalnız uygulama öne gelince yapar (#60497): aynı denetim burada da istenir, oran değişmediyse bir şey göndermez.
   *
   * Ekran YOĞUNLUĞU değişince (Ekran yakınlaştırma, katlanan telefon) pencerenin piksel boyu aynı kalır, kök görünüm kendiliğinden yeniden ölçülmez:
   * yerleşim eski ende kalır, sağdaki simgeler ve alt sekmeler ekran dışına taşardı (YT-21). Ölçüler tazelenir ve kök bir kez yeniden ölçülür; JavaScript
   * yeni boyu o yerleşimden öğrenir; gezgin sayfalarının saklı boyu ayrıca tazelenir (`refreshScreens`). Uygulama yeniden başlamaz.
   * `post`: Expo `super` çağrısını kilitli bir eşyordamda sürdürür, bizimki ondan sonra koşar.
   */
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    (reactHost?.currentReactContext?.getNativeModule("DeviceInfo") as? LifecycleEventListener)?.onHostResume()
    val root = reactDelegate?.reactRootView ?: return
    root.post {
      DisplayMetricsHolder.initDisplayMetrics(this)
      root.requestLayout()
      refreshScreens(root)
    }
  }

  /**
   * `react-native-screens` sayfayı, yoğunluktan bağımsız birimle yazdığı boyda sabitler ve bu boyu yalnız PİKSEL boyu değişince yeniler. Yoğunluk tek
   * başına değişince sayfa eski boyda kalırdı (gerçek telefon 01-01: 720 piksellik ekranın %53'ü). React Native'in açık duran penceresi de (`Modal`) boyunu
   * öyle saklar (GE-8). İkisinin kendi yolu çağrılır: hiçbir şey yeniden kurulmaz, yazılanlar ve penceredeki ACİL DURDUR yerinde kalır.
   */
  private fun refreshScreens(view: View) {
    if (view is Screen && view.width > 0) view.updateState(view.width, view.height, view.top)
    // Açık pencerenin kökü ağaçta görünmez (`getChildAt` onun çocuklarını verir), çocuğundan ulaşılır.
    if (view is ReactModalHostView) {
      val dialog = view.getChildAt(0)?.parent as? ReactModalHostView.DialogRootViewGroup
      if (dialog != null && dialog.width > 0) dialog.updateState(dialog.width, dialog.height)
    }
    if (view is ViewGroup) for (i in 0 until view.childCount) refreshScreens(view.getChildAt(i))
  }

  /** Olay tüketilmez, değiştirilmez (`OtherFingers`). */
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    OtherFingers.tell(event, findViewById(android.R.id.content))
    return super.dispatchTouchEvent(event)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
