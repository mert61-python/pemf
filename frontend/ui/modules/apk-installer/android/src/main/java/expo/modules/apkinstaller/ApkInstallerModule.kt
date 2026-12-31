package expo.modules.apkinstaller

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest

/**
 * APK'yi DOGRUDAN Android paket yukleyicisine teslim eder.
 *
 * NEDEN YEREL BIR MODUL (2026-08-17, sahip bildirimi: "indirme bitince paylasma ekrani geliyor,
 * direkt yuklemeye gecmesi gerekiyor; paylasip napcak kullanici apk'yi"):
 *
 * Onceki yol `expo-sharing` idi ve ASLA calisamazdi: `Sharing.shareAsync` bir ACTION_SEND
 * niyeti uretir; Android paket yukleyicisi ACTION_SEND'i DEGIL, ACTION_VIEW/INSTALL_PACKAGE'i
 * karsilar. Bu yuzden secicide yalniz WhatsApp/Telegram/Drive gibi paylasim hedefleri cikiyordu.
 * `Linking.openURL` de ise yaramaz: RN ACTION_VIEW'a FLAG_GRANT_READ_URI_PERMISSION EKLEMEZ,
 * yukleyici content:// adresini okuyamaz. `expo-intent-launcher`in o gun KARARLI surumu
 * yoktu (yalnizca canary) -> tibbi cihaz APK'sina canary native modul konmadi; bu modul onun yerini tutuyor.
 *
 * Kalan dogru yol: dogru bayraklarla ACTION_VIEW'i kendimiz kurmak. Modul dis bagimlilik
 * icermez, uygulamanin kendi kaynagindadir ve tek is yapar.
 *
 * GUVENLIK: burasi bir kurulum KAPISI degil. Android, kurulu uygulamayla AYNI anahtarla
 * imzalanmamis APK'yi guncelleme olarak KABUL ETMEZ; asil dogrulama isletim sistemindedir.
 * Kullanici onayi da her zaman sistem tarafindan alinir (sessiz kurulum YOKTUR).
 */
class ApkInstallerModule : Module() {

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ApkInstaller")

    /**
     * "Bilinmeyen kaynaklardan uygulama yukleme" izni verilmis mi?
     * Android 8 oncesinde boyle bir uygulama-basina izin yoktur -> her zaman true.
     */
    Function("kurulumIzniVarMi") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        true
      } else {
        context.packageManager.canRequestPackageInstalls()
      }
    }

    /**
     * Izin ekranini DOGRUDAN bu uygulama icin acar. Kullaniciya "Ayarlar'a gidin, uygulamayi
     * bulun, izni acin" demek yerine tek dokunusla dogru ekrana goturur.
     */
    AsyncFunction("izinEkraniniAc") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@AsyncFunction false
      val intent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${context.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      baslat(intent)
      true
    }

    /**
     * Dosyanin SHA-256 ozetini (kucuk harf hex) hesaplar; dosya yoksa bos dize doner.
     *
     * DENETIM 2026-08-23 (M11): indirilen APK kurulumdan once HIC dogrulanmiyordu — tek kapi
     * BOYUT esitligiydi ve `MobilSurum.sha256` kod tabaninda hicbir yerde okunmuyordu. Oysa
     * yayindaki manifest'in kendi notu "SHA256 dogrular" diye SOZ VERIYOR ve yayin runbook'u o
     * soze guveniyordu: sha yanlis yazilsa kimse fark etmezdi. Launcher paketleri
     * (`verify::verify_file`) dogrulaniyor; APK guncelleme zincirindeki TEK dogrulanmayan
     * varliktı.
     *
     * ⚠️ NEDEN YEREL: paket ~128 MB. JS tarafinda hash almak dosyayi bellege okumayi gerektirir;
     * burada 1 MB'lik tamponla AKITILARAK hesaplanir (sabit bellek). `expo-crypto` bagimliligi
     * da eklenmez.
     */
    AsyncFunction("sha256") { yol: String ->
      val dosya = dosyayaCevir(yol)
      if (!dosya.exists()) return@AsyncFunction ""
      val ozet = MessageDigest.getInstance("SHA-256")
      dosya.inputStream().use { akis ->
        val tampon = ByteArray(1024 * 1024)
        while (true) {
          val n = akis.read(tampon)
          if (n <= 0) break
          ozet.update(tampon, 0, n)
        }
      }
      ozet.digest().joinToString("") { "%02x".format(it) }
    }

    /**
     * APK'yi paket yukleyicisine gonderir. `yol` bir `file://` adresi ya da duz dosya yolu olabilir.
     *
     * FileProvider ZORUNLU: Android 7'den beri intent'e `file://` koymak FileUriExposedException
     * firlatir. FLAG_GRANT_READ_URI_PERMISSION olmadan da yukleyici dosyayi okuyamaz ("paket
     * ayristirilirken sorun olustu"). Ikisi de burada veriliyor.
     */
    AsyncFunction("apkKur") { yol: String ->
      val dosya = dosyayaCevir(yol)
      if (!dosya.exists()) return@AsyncFunction false
      val icerikUri = FileProvider.getUriForFile(
        context,
        "${context.packageName}.apkinstaller.fileprovider",
        dosya
      )
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(icerikUri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      baslat(intent)
      true
    }

    /**
     * Indirme suresince on-plan servisi baslatir (bkz. DownloadService) — ekran kilidi /
     * arka plan, sureci ve ag erisimini kesmesin (saha bildirimi 2026-08-27). Uygulama
     * ON-PLANDAYKEN cagrilir (FGS baslatma kisiti bu yuzden sorun degil). Hata YUTULUR:
     * servis bir guvencedir, baslamamasi indirmeyi dusurmemeli.
     */
    AsyncFunction("indirmeServisiniBaslat") { baslik: String?, metin: String?, kanalAdi: String? ->
      try {
        val niyet = Intent(context, DownloadService::class.java)
          .putExtra("baslik", baslik)
          .putExtra("metin", metin)
          .putExtra("kanalAdi", kanalAdi)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(niyet)
        } else {
          context.startService(niyet)
        }
        true
      } catch (e: Exception) {
        false
      }
    }

    /**
     * Indirme bitti/dustu — on-plan servisini durdur (bildirim kalkar). Hata yutulur.
     *
     * ⚠️ DUZ `stopService` KULLANMA — saha cokmesi 2026-08-29 (Galaxy S23 / Android 16):
     * indirme cok hizli bittiginde (or. APK zaten tam inmis) durdurma, servis
     * `startForeground()` cagirmadan ONCE yetisiyordu; cerceve bunu olumcul sayip uygulamayi
     * olduruyordu (`ForegroundServiceDidNotStartInTimeException`, olculen aralik 23 ms).
     *
     * Bunun yerine servise DUR-NIYETI gonderiyoruz: servis once kendini on plana alir
     * (baslatma borcunu kapatir), sonra kendini durdurur. Servis hic yaratilmamis olsa bile
     * sira dogru kalir. `stopService` yalnizca bu yol reddedilirse geri-cekilmedir — o noktada
     * servis ya zaten on plandadir ya da hic baslamamistir; iki durumda da guvenlidir.
     */
    AsyncFunction("indirmeServisiniDurdur") {
      val durNiyeti = Intent(context, DownloadService::class.java)
        .putExtra(DownloadService.EXTRA_DUR, true)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(durNiyeti)
        } else {
          context.startService(durNiyeti)
        }
        true
      } catch (e: Exception) {
        // Arka planda FGS baslatma reddedilebilir (Android 12+). Servis o an calisiyorsa
        // zaten on plandadir; duz durdurma bu durumda cokme uretmez.
        try {
          context.stopService(Intent(context, DownloadService::class.java))
          true
        } catch (e2: Exception) {
          false
        }
      }
    }
  }

  /**
   * Mumkunse ETKIN EKRANDAN baslat: yukleyici kapaninca kullanici uygulamaya geri doner.
   * Etkin ekran yoksa (arka plan) uygulama baglamindan baslatilir; NEW_TASK zaten eklenmistir.
   */
  private fun baslat(intent: Intent) {
    val aktivite = appContext.currentActivity
    if (aktivite != null) {
      aktivite.startActivity(intent)
    } else {
      context.startActivity(intent)
    }
  }

  /** `file:///a/b.apk`, `/a/b.apk` ve `content://` olmayan her bicimi File'a cevirir. */
  private fun dosyayaCevir(yol: String): File {
    val uri = Uri.parse(yol)
    return if (uri.scheme == "file") File(requireNotNull(uri.path)) else File(yol)
  }
}
