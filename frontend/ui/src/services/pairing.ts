// Author: mertaygn, cglrgrkn
/**
 * CİHAZ EŞLEŞTİRME — kod/kimlik ile uzak cihaza bağlanmanın TEK YOLU.
 *
 * NEDEN AYRI SERVİS (2026-08-13): bu akış Ayarlar ekranının içinde gömülüydü. Farklı ağdaki
 * ilk açılışta kullanıcıyı yönlendiren yeni bir karşılama akışı da aynı işi yapacaktı; aynı
 * mantığı ikinci kez yazmak, güvenlik değişmezlerinin iki kopyadan birinde eskimesi demekti.
 * Bu oturumda tam olarak o hatanın (paralel çözümleme yolları) bedeli ödendi.
 *
 * KORUNAN GÜVENLİK DEĞİŞMEZLERİ — sıralama dahil DEĞİŞTİRMEYİN:
 *   1. Çözümleme SEBEBİYLE döner (bkz. deviceRegistry): "kod yanlış" ile "cihazda uzaktan
 *      erişim kapalı" AYRI şeylerdir; ikisini `null`a indirmek kullanıcıyı yanlış yere bakmaya
 *      yönlendirir (2026-08-12 saha bildirimi).
 *   2. KAYDETMEDEN ÖNCE `/api/health` doğrulanır ve `device_id` KARŞILAŞTIRILIR. Cloudflare
 *      tünel URL'i başka bir kliniğe yeniden atanmış ya da Supabase satırı zehirlenmişse,
 *      kimlik uyuşmazlığında BAĞLANILMAZ — yanlış hastaya komut gönderme riski.
 *   3. Kod yolunda token TAKASI yapılır ve SONUCU denetlenir. Eskiden sonuç yok sayılıyordu →
 *      "bağlandı ✓" deniyor ama sonraki her istek 401 alıyordu (audit P0/#25). Kimlik yolunda da
 *      erişim anahtarı ŞART (D3.47 · A-60): cihazdan alınır ya da saklı anahtar bu cihazda sınanır.
 *   4. Oturum içi bağlantı (`updateServiceConfig`) YALNIZ takas başarılıysa değişir. Kod
 *      reddedilirse ya da takas sürerken bağlantı ÖNCEKİ cihazda kalır — ACİL DURDUR dahil her
 *      istek oraya gider (A-52 / İG-6.3).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import { serviceConfig, servisTabanlariniCoz, setStoredDeviceId, updateServiceConfig } from "@/services/config";
import { deviceConnected } from "@/services/deviceData";
import { uzakCihaziKimlikleCoz, uzakCihaziKodlaCoz } from "@/services/deviceRegistry";
import { checkHealth, exchangeCodeForToken, kimlikYoluErisimi } from "@/services/discovery";
import { isPrivateHost } from "@/services/duzHttpKapisi";
import { eslesmeTamam } from "@/services/eslesmeDurumu";
import i18n from "i18next";

/** Girdi 8 karakteri aşmıyorsa EŞLEŞTİRME KODU, aşıyorsa CİHAZ KİMLİĞİ kabul edilir. */
export const KOD_MAX_UZUNLUK = 8;

export type EslesmeSonuc =
  | { durum: "ok"; url: string; deviceId: string }
  /** Çözümleme sebepleri (deviceRegistry ile birebir). */
  | { durum: "yok" }
  /** Cihaz kayıtlı ama uzak adresi yok. `sonGorulme`: bulut kaydının son güncellenme anı
   *  (ISO). Kayıt eskiyse sorun "uzaktan erişim kapalı" DEĞİL, cihazın buluta hiç
   *  yazamamasıdır (denetim 2026-08-28 #02). */
  | { durum: "adres_yok"; sonGorulme?: string }
  | { durum: "bayat" }
  | { durum: "hata" }
  /** Kayıt bulundu ama cihaz şu an yanıt vermiyor / kimlik doğrulanamadı. */
  | { durum: "ulasilamiyor" }
  /** Dönen adres biçimsel olarak geçersiz — mevcut ayarı BOZMA. */
  | { durum: "gecersiz_adres" }
  /** Bağlandı ama kod token'a çevrilemedi → istekler 401 olurdu; dürüstçe bildir. */
  | { durum: "kod_reddedildi" }
  /** D3.47 · A-60: kimlikle bulundu ama erişim anahtarı alınamadı / saklı anahtar bu cihazda geçmiyor → BAĞLANILMADI. */
  | { durum: "jeton_yok" }
  /** BG82: cihaz kodu tanımadı (yanlış ya da kullanılmış) ve başka cihazda da bulunamadı. `cloudDown`: başka cihaza BAKILAMADI (internet yok). */
  | { durum: "kod_gecersiz"; cloudDown?: boolean }
  /** BG82: cihaz bu telefona ara verdi (8 yanlış kod → 60 sn). */
  | { durum: "cok_deneme" }
  /** BG82: kod doğruydu ama cihazın eşleşme listesi dolu. */
  | { durum: "kayit_dolu" }
  /** BG82: cihaz yanıt verdi ama eşleştirmeyi tamamlayamadı (5xx). */
  | { durum: "cihaz_tamamlayamadi" };

/** Cihazın takas yanıtı → neden. Uç yoksa (404 — eski sürüm) ya da yanıt yoksa neden BİLİNMEZ → `null`. */
function deviceRejection(status: number): EslesmeSonuc | null {
  if (status === 403) return { durum: "kod_gecersiz" };
  if (status === 429) return { durum: "cok_deneme" };
  if (status === 409) return { durum: "kayit_dolu" };
  return status >= 500 ? { durum: "cihaz_tamamlayamadi" } : null;
}

/** Mesajın söylendiği an uygulamanın bağlantı durumu (Y42). */
export type EslesmeBaglami = {
  /** Uygulama ŞU AN bir cihaza bağlı mı (WS canlı)? Yalnız `true` iken "bağlantı önceki cihazda kaldı" denir. */
  oncekiCihazaBagli?: boolean;
  /** DA-57: kullanıcı BAŞKA cihaza geçmek istiyor — kod bağlı cihazın değilse ve internet yoksa eksik olan kod değil internet olabilir. */
  changingDevice?: boolean;
};

/** Kullanıcıya gösterilecek metin — TEK KAYNAK (iki ekran da aynısını söylesin). */
export function eslesmeMesaji(s: EslesmeSonuc, baglam: EslesmeBaglami = {}): string {
  switch (s.durum) {
    case "ok":
      return i18n.t("ayarlar.eslestirme.sonucOk");
    case "adres_yok": {
      // ⚠️ DENETİM 2026-08-28 #02 — ESKİ CÜMLE İKİ KEZ YANLIŞ YÖNE KİLİTLİYORDU:
      // "Cihazın kendi ekranından uzaktan erişimi açın; kod doğru."
      // Ölçülen saha durumunda uzaktan erişim ZATEN AÇIK ve kodun doğru olduğu da bilinmiyor —
      // cihaz bulut kaydına 13 gündür yazamıyordu (sır uyuşmazlığı), yani buluttaki kod
      // ekrandakinden farklı olabilir. Kayıt bayatsa bunu SÖYLE; "kod doğru" iddiasını kaldır.
      const gun = s.sonGorulme ? Math.floor((Date.now() - new Date(s.sonGorulme).getTime()) / 86400000) : null;
      if (gun !== null && gun >= 1) {
        return (
          i18n.t("ayarlar.eslestirme.sonuc.adresYokBayat", { count: gun })
        );
      }
      return (
        i18n.t("ayarlar.eslestirme.sonuc.adresYok")
      );
    }
    case "bayat":
      return i18n.t("ayarlar.eslestirme.sonuc.bayat");
    case "hata":
      return i18n.t("ayarlar.eslestirme.sonuc.bulutaUlasilamadi");
    case "ulasilamiyor":
      return i18n.t("ayarlar.eslestirme.sonuc.ulasilamiyor");
    case "gecersiz_adres":
      return i18n.t("ayarlar.eslestirme.sonuc.gecersizAdres");
    case "kod_reddedildi":
      // ⚠️ Y42 (sahip, 2026-10-01): A-52 cümlesi ("bağlantı önceki cihazda kaldı") YALNIZ bir cihaza
      // bağlıyken doğrudur. Çevrimdışı rehberde "önceki cihaz" yoktur; bağlam bilinmiyorsa da iddia edilmez.
      if (baglam.oncekiCihazaBagli === true) {
        return i18n.t("ayarlar.eslestirme.sonuc.kodReddiOnceki");
      }
      return i18n.t("ayarlar.eslestirme.sonuc.kodReddi");
    case "kod_gecersiz":
      if (s.cloudDown && baglam.changingDevice) return i18n.t("ayarlar.eslestirme.sonuc.baskaCihazInternet");
      return i18n.t("ayarlar.eslestirme.sonuc.kodGecersiz");
    case "cok_deneme":
      return i18n.t("ayarlar.eslestirme.sonuc.cokDeneme");
    case "kayit_dolu":
      return i18n.t("ayarlar.eslestirme.sonuc.kayitDolu");
    case "cihaz_tamamlayamadi":
      return i18n.t("ayarlar.eslestirme.sonuc.cihazTamamlayamadi");
    case "jeton_yok":
      // A-60: "bağlanıldı" DENMEZ; eksik olan (erişim anahtarı) ve çaresi söylenir. Y42 bağlam kuralı aynı.
      if (baglam.oncekiCihazaBagli === true) {
        return i18n.t("ayarlar.eslestirme.sonuc.jetonYokOnceki");
      }
      return i18n.t("ayarlar.eslestirme.sonuc.jetonYok");
    default:
      // ⚠️ DÜRÜST MESAJ (denetim 2026-08-17): bu dal YALNIZ "kod yanlış" demek DEĞİL. Sunucudaki
      // `resolve_device` tazelik penceresi dışında kalan (uzun süredir kapalı) cihaz da buraya
      // düşer. Eskiden yalnız "Kodu kontrol edin" deniyordu ve kullanıcı yanlış yöne bakıp kodu
      // defalarca kontrol ediyordu — 2026-08-12 saha bildiriminin aynısı. Cümle pencere
      // genişletilmeden ÖNCE de SONRA da doğru: 30 günden eski cihaz hâlâ buraya düşer.
      return (
        i18n.t("ayarlar.eslestirme.sonuc.bulunamadi")
      );
  }
}

/**
 * Kod ya da cihaz kimliğiyle uzak cihaza bağlan; başarılıysa adresi ve kimliği KALICI yaz.
 *
 * Çağıran yalnız arayüz işini yapar (toast, durum rozeti, WS yeniden bağlama) — bağlantı
 * kararının kendisi burada, tek yerde verilir.
 */
export async function cihazaBaglan(girdi: string): Promise<EslesmeSonuc> {
  const sonuc = await _cihazaBaglan(girdi);
  if (sonuc.durum === "ok") eslesmeTamam();
  return sonuc;
}

/**
 * LE1 (istem 68 · Y329): kodla eşleştirmede ÖNCE BAĞLI olunan cihaza (klinik ağı — özel adres) doğrudan takas. Kod o cihazınsa doğru
 * cihaz odur (backend kodu kendi sırrıyla karşılaştırır); değilse 403 → `null` → bugünkü uzak çözümleme. NEDEN: kodla eşleştirme
 * önce Supabase'e gidiyordu → internetsiz PEMF-Gateway hotspot'unda telefon eşleşemiyordu (ölçüldü); LAN artık eşleştirmesiz
 * anahtar vermediği için bu yol ZORUNLU. Bağlantı DEĞİŞMEZ (aynı cihaz — A-52 değişmezi); tünel / genel adreste uygulanmaz.
 *
 * BG82: cihazın ret nedeni de döner (eskiden yutuluyor, ardından buluta sorulup "İnternetinizi kontrol edin" deniyordu).
 */
async function bagliCihazaTakas(kod: string): Promise<EslesmeSonuc | null> {
  try {
    const taban = String(serviceConfig?.apiBaseUrl ?? "").replace(/\/api\/?$/, "");
    if (!isPrivateHost(new URL(taban).hostname)) return null;
    let rejection: EslesmeSonuc | null = null;
    if (!(await exchangeCodeForToken(taban, kod, (status) => { rejection = deviceRejection(status); }))) return rejection;
    await checkHealth(taban); // kimliği sakla (yanlış-cihaz koruması); bağlantı aynı kalır
    return { durum: "ok", url: taban, deviceId: "" };
  } catch {
    return null; // adres çözülemedi / taklit yapılandırma → bugünkü uzak çözümleme yolu
  }
}

const withoutCloud = (s: EslesmeSonuc): EslesmeSonuc => (s.durum === "kod_gecersiz" ? { ...s, cloudDown: true } : s);

async function _cihazaBaglan(girdi: string): Promise<EslesmeSonuc> {
  const input = girdi.trim();
  if (!input) return { durum: "yok" };
  // BG82: bağlı cihaz kodu tanımadı / ara verdi → kod BAŞKA bir cihazın olabilir, bulutta aranır; bulut da bulamazsa neden budur (internet değil).
  let localRejection: EslesmeSonuc | null = null;

  try {
    const kodMu = input.length <= KOD_MAX_UZUNLUK;
    if (kodMu) {
      const yerel = await bagliCihazaTakas(input);
      if (yerel && yerel.durum !== "kod_gecersiz" && yerel.durum !== "cok_deneme") return yerel;
      localRejection = yerel;
    }
    const c = kodMu ? await uzakCihaziKodlaCoz(input) : await uzakCihaziKimlikleCoz(input);
    if (c.durum !== "bulundu") {
      if (localRejection && c.durum === "yok") return localRejection;
      if (localRejection && c.durum === "hata") return withoutCloud(localRejection);
      // ⚠️ DENETİM 2026-08-28 #02: `adres_yok` dalında `deviceRegistry` `device`i (dolayısıyla
      // `last_seen`i) DÖNDÜRÜYOR ama burada atılıyordu. Oysa arızayı yaşayan kişi tam da bu
      // uzak operatördür: cihazın bulut kaydı 13 gündür güncellenmediği hâlde kendisine
      // "uzaktan erişimi açın; kod doğru" deniyor — ikisi de yanlış yöne kilitliyor.
      // Kaydın ne kadar bayat olduğunu taşırsak mesaj gerçeği söyleyebilir.
      if (c.durum === "adres_yok" && c.device?.last_seen) {
        return { durum: "adres_yok", sonGorulme: c.device.last_seen };
      }
      return { durum: c.durum };
    }

    const url = c.url;
    const deviceId = c.device.device_id;

    // (2) Kaydetmeden ÖNCE canlılık + KİMLİK doğrulaması. [5.9]: kimligiKaydet:false —
    // checkHealth'in "başarılı yanıtta deviceId'yi sakla" yan etkisi token takasından ÖNCE
    // koştuğu için, takas düşse de kayıtlı kimlik B cihazına dönüyordu (F3 delinmesi).
    // Kalıcı kimlik yazımı yalnız takas başarılıysa aşağıdaki setStoredDeviceId'de.
    if (!(await checkHealth(url, deviceId, { kimligiKaydet: false }))) return { durum: "ulasilamiyor" };

    // Geçersiz adres mevcut ayarı BOZMASIN — burada YALNIZ doğrulanır, uygulanmaz (değişmez 4).
    if (!servisTabanlariniCoz(url)) return { durum: "gecersiz_adres" };

    // (3) Kod yolunda token takası — sonucu DENETLE. Takas açık `url` ile yapılır; oturum içi
    // bağlantı bu sırada DEĞİŞMEZ.
    // D3.47 · A-60: kimlik yolunda da anahtar ŞART (eskiden `true` — anahtarsız "bağlanıldı ✓", uzakta her istek 401).
    const tokenOk = kodMu ? await exchangeCodeForToken(url, input) : await kimlikYoluErisimi(url);

    // ⚠️ TOKEN YOKSA KALICI YAZIM YOK (denetim 2026-08-17). Eskiden takas düşse de adres+device_id
    // diske yazılıyor, fonksiyon yalnızca `kod_reddedildi` dönüyordu. İKİ CİHAZLI klinikte sonuç:
    // telefon A cihazıyla LAN'da çalışırken B'nin kodu girilir, health+device_id geçer ama takas
    // 429/404 ile düşer → adres B-TÜNELİNE yazılır, A'nın LAN adresi diskten SİLİNMİŞ olur,
    // token yoktur → REST 401 / WS 1008. Kullanıcı Ayarlar'dan kodu tekrar girmeden düzelmez.
    // ⚠️ A-52 / İG-6.3 (2026-10-01): OTURUM İÇİ bağlantı da DEĞİŞMEZ. Eskiden `updateServiceConfig`
    // takastan ÖNCE çağrılıyor ve ret sonrası geri alınmıyordu → oturum B'de kalıyor, A'nın ACİL
    // DURDUR'u B'ye gidiyordu (ölçüldü: 7/7 istek B'ye, uç auth-muaf olduğu için B'de YÜRÜTÜLDÜ;
    // A'nın bobinleri sürdü). Takas sürerken basılan ACİL DURDUR da A'ya gider: eşleştirme
    // doğrulanmadan operatörün durdurmak istediği cihaz hâlâ A'dır.
    if (!tokenOk) return { durum: kodMu ? "kod_reddedildi" : "jeton_yok" };

    // Takas başarılı (ya da kimlik yolu) → bağlantı ŞİMDİ yeni cihaza geçer.
    if (!updateServiceConfig(url)) return { durum: "gecersiz_adres" };

    await setStoredDeviceId(deviceId);
    try {
      await AsyncStorage.setItem("@pemf_server_address", url);
    } catch {
      // Adres kalıcı yazılamadıysa oturum içi bağlantı yine çalışır; sonraki açılışta keşif devreye girer.
    }
    deviceConnected(deviceId); // DA-57: önceki cihazın hastası / listesi yeni cihazda kalmaz

    return { durum: "ok", url, deviceId };
  } catch {
    return localRejection ? withoutCloud(localRejection) : { durum: "hata" };
  }
}
