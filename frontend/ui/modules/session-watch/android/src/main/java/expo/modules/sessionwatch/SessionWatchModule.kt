package expo.modules.sessionwatch

import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Seans izleme hizmetini başlatır. DURDURMA işlevi BİLEREK yok: hizmet yalnız JavaScript görevi bitince durur — `stopService` hizmet
 * `startForeground` çağırmadan yetişirse Android uygulamayı öldürür (saha çökmesi 2026-08-29, bkz. DownloadService).
 */
class SessionWatchModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SessionWatch")

    /** Android uygulama arkadayken başlatmayı reddedebilir → `false`. */
    AsyncFunction("start") { title: String, text: String, channelName: String ->
      try {
        val intent = Intent(context, SessionWatchService::class.java)
          .putExtra("title", title)
          .putExtra("text", text)
          .putExtra("channelName", channelName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (e: Exception) {
        false
      }
    }
  }
}
