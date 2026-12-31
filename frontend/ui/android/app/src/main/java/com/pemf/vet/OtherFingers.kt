package com.pemf.vet

import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.Window
import androidx.annotation.RequiresApi

import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.interfaces.ExtraWindowEventListener
import com.facebook.react.uimanager.PixelUtil.pxToDp
import com.facebook.react.uimanager.RootView

/**
 * HASTA GÜVENLİĞİ: sayfa kayarken React Native öteki parmakları JavaScript'e bildirmez, ikinci parmakla ACİL DURDUR kaybolurdu. İlk parmağın inişi
 * dışındaki her iniş ve kalkış ayrıca söylenir (`secondFingerStop.ts`, orada YALNIZ durdurma düğmelerine bakılır). Olay tüketilmez, değiştirilmez.
 * Açık pencere (`Modal`) ayrı sistem penceresidir, dokunuşu etkinliğe uğramaz: React Native pencereyi açınca haber verir, oradaki dokunuş da söylenir.
 */
object OtherFingers : ReactInstanceEventListener, ExtraWindowEventListener {
  /** `at`: olayın saati; aynı parmağın React Native'den gelen haberi bununla tanınır. Yer, `root`un sol üstünden sayılır. */
  fun tell(event: MotionEvent, root: View) {
    val down = event.actionMasked == MotionEvent.ACTION_POINTER_DOWN
    if (down || event.actionMasked == MotionEvent.ACTION_POINTER_UP || event.actionMasked == MotionEvent.ACTION_UP) {
      val i = event.actionIndex
      val origin = IntArray(2).also { root.getLocationInWindow(it) }
      (root.context.applicationContext as ReactApplication).reactHost?.currentReactContext?.emitDeviceEvent("otherFinger", Arguments.makeNativeMap(mapOf(
        "gesture" to event.downTime.toDouble(), "id" to event.getPointerId(i), "at" to event.eventTime.toDouble(), "down" to down,
        "x" to (event.getX(i) - origin[0]).pxToDp(), "y" to (event.getY(i) - origin[1]).pxToDp())))
    }
  }

  override fun onReactContextInitialized(context: ReactContext) = context.addExtraWindowEventListener(this)

  /** Pencere gösterilir gösterilmez, ilk dokunuştan önce gelir. */
  override fun onExtraWindowCreate(window: Window) {
    var root: View? = window.decorView.findViewById(android.R.id.content)
    while (root != null && root !is RootView) root = (root as? ViewGroup)?.getChildAt(0)
    val own = window.callback
    if (root != null && own != null) window.callback = TellingCallback(own, root)
  }

  override fun onExtraWindowDestroy(window: Window) = Unit
}

/** Pencerenin kendi karşılıkları aynen çalışır. Son ikisi Java'da gövdeli tanımlı olduğu için `by` onları kendiliğinden aktarmaz. */
private class TellingCallback(private val own: Window.Callback, private val root: View) : Window.Callback by own {
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    OtherFingers.tell(event, root)
    return own.dispatchTouchEvent(event)
  }

  override fun onProvideKeyboardShortcuts(data: List<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) = own.onProvideKeyboardShortcuts(data, menu, deviceId)

  @RequiresApi(26)
  override fun onPointerCaptureChanged(hasCapture: Boolean) = own.onPointerCaptureChanged(hasCapture)
}
