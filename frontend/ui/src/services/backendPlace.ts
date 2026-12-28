// Author: mertaygn, cglrgrkn
/**
 * backendPlace — "backend bu makinede mi?" kararı TEK kaynakta, yerel modül (expo-file-system / expo-sharing) bağımlılığı OLMADAN.
 *
 * ⚠️ 2-D (D2.E01): Ayarlar'daki şifreli yedek de bu kararı kullanır. Karar eskiden yalnız `downloadFile.ts`'teydi; onu Ayarlar ekranına
 * almak jest'te `expo-sharing` yerel modülünü çekip ekranı render eden süitleri YÜKLETMİYORDU (ölçüldü: "Cannot find native module
 * 'ExpoSharing'"). `dosyaIndir` bu işlevi buradan yeniden dışa aktarır — mevcut içe aktarımlar değişmez.
 */
import { serviceConfig } from "@/services/config";

/**
 * Backend BU MAKİNEDE mi koşuyor?
 *
 * ⚠️ 2026-09-11 SAHA ARIZASI: "Excel/CSV İndir" ve "Tümünü PDF İndir" düğmeleri masaüstü
 * uygulamasında HİÇBİR ŞEY YAPMIYORDU. Arayüz Tauri v2 **WebView2** penceresinde koşuyor
 * ve `<a download>` orada ancak uygulama bir indirme işleyicisi kaydederse çalışır —
 * `launcher/app/src/main.rs` hiçbir `on_download`/dialog/fs eklentisi KAYDETMİYOR.
 * Tıklama sessizce ölüyordu; üstelik kod `a.click()`ten sonra hiçbir geri bildirim
 * vermediği için "çalıştı" ile "öldü" AYNI görünüyordu.
 *
 * Backend aynı makinede koştuğunda dosyayı ONA yazdırmak sorunu Tauri'ye hiç dokunmadan
 * çözer (launcher yeniden yayınlanmak zorunda kalmaz — sahada tek makine var, yayın durdu).
 *
 * ⚠️ SADECE YEREL: uzak/LAN backend'de `kaydet=1` dosyayı KARŞI MAKİNENİN masaüstüne
 * yazardı — operatör dosyayı asla göremezdi. O yüzden yalnız localhost/127.0.0.1 kabul
 * edilir ve tarayıcı/mobil yolu olduğu gibi korunur.
 */
export function backendBuMakinede(): boolean {
  try {
    const u = new URL(serviceConfig.apiBaseUrl, "http://localhost");
    return loopbackHostMu(u.hostname);
  } catch {
    return false;
  }
}

/**
 * LE1 f2 (istem 68 · 66 CT1 bulgusu): "cihazın kendisi" kümesi backend'deki `pemf_backend.security.auth.loopback_adresi_mi` ile AYNI — 127.0.0.0/8 ·
 * ::1 · ::ffff:127.x (+ `localhost`). ⚠️ WHATWG `URL.hostname` IPv6'yı KÖŞELİ verir (`[::1]`) ve IPv4-eşlemeliyi onaltılığa çevirir
 * (`[::ffff:127.0.0.1]` → `[::ffff:7f00:1]`); eskiden yalnız "::1" dizesi karşılaştırılıyordu → cihazın kendi ekranı IPv6 ile açılınca
 * "başka makine" sanılıyordu (YS2 `kaydet=1`, YS3e indirme, Eşleşmiş cihazlar kartı bu karara dayanır). Ad çözümlemesi YAPILMAZ.
 */
export function loopbackHostMu(hostname: string): boolean {
  const h = String(hostname || "").trim().toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  if (h === "localhost" || h === "::1" || h === "0:0:0:0:0:0:0:1") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) return v4.slice(1).every((o) => Number(o) <= 255) && Number(v4[1]) === 127;
  const esleme = /^(?:0:0:0:0:0:|::)ffff:(.+)$/.exec(h);
  if (!esleme) return false;
  const kuyruk = esleme[1];
  if (kuyruk.includes(".")) return loopbackHostMu(kuyruk);
  const ust = /^([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(kuyruk);
  return !!ust && (parseInt(ust[1], 16) >> 8) === 127;
}
