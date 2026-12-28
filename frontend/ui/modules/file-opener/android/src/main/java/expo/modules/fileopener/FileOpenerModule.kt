package expo.modules.fileopener

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * İndirilen dosyayı (`content://` adresi, uygulamanın kendi FileProvider'ından) türüne uygun uygulamada açar. Okuma izni yalnız açılan
 * uygulamaya ve yalnız bu dosya için verilir. Açan uygulama var mı diye önceden SORULMAZ: Android 11+ görünürlük kuralı `<queries>`
 * olmadan "yok" der; başlatma ise görünürlükten bağımsızdır, uygulama yoksa `ActivityNotFoundException` gelir.
 */
class FileOpenerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FileOpener")

    AsyncFunction("open") { contentUri: String, mimeType: String ->
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(Uri.parse(contentUri), mimeType)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        (appContext.currentActivity ?: context).startActivity(intent)
        true
      } catch (e: ActivityNotFoundException) {
        false
      }
    }
  }
}
