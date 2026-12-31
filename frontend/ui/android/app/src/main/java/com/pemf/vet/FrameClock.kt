package com.pemf.vet

import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import com.facebook.react.internal.ChoreographerProvider

/**
 * SEANS İZLEME (DA-30): React Native `setTimeout` / `setInterval`i ekranın çizim karesinde yürütür (`JavaTimerManager`). Android uygulama arkaya geçince
 * kare işaretini birkaç saniye sonra keser → izleme hizmeti sürerken bile zamanlayıcılar duruyordu: hizmet seanstan sonra kapanmıyor, kopan bağlantı
 * yeniden kurulmuyordu (telefonda ölçüldü, Android 17). Kare [FALLBACK_MS] içinde gelmezse aynı çağrı ana iş parçacığının saatinden gelir; ilk gelen
 * ötekini iptal eder, çağrı BİR kezdir. Ekrandayken kare birkaç ms'de gelir, yedek çalışmaz. İzleme yokken React Native arkada kare istemez → pil harcanmaz.
 */
class FrameClock private constructor() : ChoreographerProvider.Choreographer {
  private val frames = Choreographer.getInstance()
  private val handler = Handler(Looper.getMainLooper())
  private var waiting: Choreographer.FrameCallback? = null
  private val onFrame = Choreographer.FrameCallback { deliver(it) }
  private val onTimeout = Runnable { deliver(System.nanoTime()) }

  /** React Native her iş parçacığından çağırır; aynı anda en çok bir çağrı bekler. */
  @Synchronized
  override fun postFrameCallback(callback: Choreographer.FrameCallback) {
    waiting = callback
    frames.postFrameCallback(onFrame)
    handler.postDelayed(onTimeout, FALLBACK_MS)
  }

  @Synchronized
  override fun removeFrameCallback(callback: Choreographer.FrameCallback) {
    waiting = null
    frames.removeFrameCallback(onFrame)
    handler.removeCallbacks(onTimeout)
  }

  /** Çağrı kilit DIŞINDA yapılır: React Native kendi kilidini alıp hemen yeniden ister. */
  private fun deliver(frameTimeNanos: Long) {
    val callback = synchronized(this) { waiting?.also { removeFrameCallback(it) } }
    callback?.doFrame(frameTimeNanos)
  }

  companion object : ChoreographerProvider {
    const val FALLBACK_MS = 250L

    /** React Native bunu ana iş parçacığında bir kez ister. */
    override fun getChoreographer(): ChoreographerProvider.Choreographer = FrameClock()
  }
}
