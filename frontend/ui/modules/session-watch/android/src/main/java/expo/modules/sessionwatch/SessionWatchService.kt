package expo.modules.sessionwatch

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext

/**
 * SEANS İZLEME ÖN PLAN HİZMETİ (DA-30 · BLD-12 · sahip kararı Y771) — isteğe bağlı, varsayılan KAPALI, yalnız seans sürerken.
 *
 * NEDEN: uygulama arkaya geçince React Native JavaScript zamanlayıcılarını durdurur (`JavaTimerManager.onHostPause`) → bağlantı koparsa
 * yeniden bağlanılmaz, haber gelmez. Etkin bir "headless" görev varken zamanlayıcılar durmaz (Android çizim karesini kesince onları `FrameClock`
 * yürütür); ön plan hizmeti sürecin öldürülmesini ve ağın kesilmesini önler. Hizmet bobinlere KOMUT GÖNDERMEZ; bildirimleri uygulamanın kendi JavaScript'i gösterir.
 *
 * BİTİŞ: hizmeti JavaScript bitirir ([finish] → `onHeadlessJsTaskFinish` → `stopSelfResult`). JavaScript yanıt vermezse son sınır
 * [BACKSTOP_MS]: görev bitmiş sayılır, uyanık tutma kilidi bırakılır (pil).
 */
class SessionWatchService : HeadlessJsTaskService() {
  private var watching = false
  /** Süren görev; uygulamada başka "headless" görev yok. */
  private var task: Int? = null
  private var lastStartId = 0

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Ön plana alma İLK iş (saha çökmesi 2026-08-29, bkz. DownloadService): `startForegroundService` borcu her yolda kapanır.
    val notification = buildNotification(intent)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    lastStartId = startId
    running = this
    if (!watching) {
      watching = true
      startTask(HeadlessJsTaskConfig(TASK_KEY, Arguments.createMap(), BACKSTOP_MS, true))
    }
    return START_NOT_STICKY // süreç ölürse kendiliğinden dirilmez: seansın hâlâ sürdüğü bilinemez
  }

  override fun onHeadlessJsTaskStart(taskId: Int) {
    task = taskId
  }

  /** `super` ÇAĞRILMAZ: onun `stopSelf()`i yoldaki yeni başlatmayı da durdurur, Android `startForeground` gelmedi diye uygulamayı öldürür. */
  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (taskId != task) return
    task = null
    watching = false
    stopSelfResult(lastStartId)
  }

  override fun onDestroy() {
    running = null
    super.onDestroy()
  }

  private fun finishTask() {
    val context = reactContext ?: return
    task?.let { HeadlessJsTaskContext.getInstance(context).finishTask(it) }
  }

  private fun buildNotification(intent: Intent?): Notification {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      // IMPORTANCE_LOW: ses / titreşim yok. Metinler JavaScript katalogundan gelir; sağdakiler yalnız yedek (TR katalogla aynı).
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, intent?.getStringExtra("channelName") ?: "Seans izleme", NotificationManager.IMPORTANCE_LOW)
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val text = intent?.getStringExtra("text") ?: "Telefon kilitliyken de haber gelir."
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(intent?.getStringExtra("title") ?: "Seans izleniyor")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setSmallIcon(smallIcon())
      .setContentIntent(open)
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .setOngoing(true)
      .build()
  }

  /** Uygulamanın durum çubuğu simgesi (manifestte de kullanılıyor); bulunamazsa sistemin genel simgesi. */
  private fun smallIcon(): Int {
    val id = resources.getIdentifier("ic_bildirim", "drawable", packageName)
    return if (id != 0) id else android.R.drawable.ic_popup_sync
  }

  companion object {
    const val TASK_KEY = "PemfSessionWatch"
    const val NOTIFICATION_ID = 4128
    const val CHANNEL_ID = "pemf_seans_izleme"
    const val BACKSTOP_MS = 4L * 60L * 60L * 1000L

    /** Ön plana geçmiş hizmet; yalnız arayüz iş parçacığında okunur ve yazılır. */
    private var running: SessionWatchService? = null

    /** Görev bitti: hizmet ve bildirimi kapanır, uyanık tutma kilidi bırakılır. Hizmet çalışmıyorsa bir şey yapmaz. */
    fun finish() {
      UiThreadUtil.runOnUiThread { running?.finishTask() }
    }
  }
}
