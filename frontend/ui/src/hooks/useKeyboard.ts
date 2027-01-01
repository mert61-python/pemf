// Author: mertaygn, cglrgrkn
/**
 * KLAVYE DURUMU + KeyboardAvoidingView davranışı — tek kaynak  [S4, 2026-09-04 denetimi]
 * =====================================================================================
 * ÖLÇÜLEN DURUM: `KeyboardAvoidingView` uygulamada YALNIZ AuthScreen'de vardı (grep). Hasta formu,
 * seans gözlem notu, CKD formu (14 alan), ayarlar ve bobin parametrelerinde klavye açılınca
 * odaklanılan giriş ve onun "Kaydet/Başlat" düğmesi klavyenin altında kalıyordu.
 *
 * TEK KURAL: uygulama kenardan kenara (edge-to-edge) çizilir; hiçbir pencere, RN `Modal`'ınki dahil, klavyeyle DARALMAZ → yer biz açarız.
 * Kabuğun sayfaları `KeyboardAvoidingView` + KAV_BEHAVIOR_PENCERE ile, pencereler ve giriş ekranı `KeyboardRoom` ile.
 * Android'in BÜTÜN sürümlerinde aynı (GE-2): React Native `setDecorFitsSystemWindows(false)`ı sürüm ayırmadan uygular; "Android 10 ve altı
 * kendisi daralır" koşulu kenardan kenara çizimden önceydi. Pencere bir gün daralsa da 'padding' çift boşluk yapmaz: çakışan yeri ölçer.
 *
 * ⚠️ DÜZELTME (2.4.5 GE-K1, sahip telefonda gördü: S23 Ultra, Android 16): eskiden `Modal` için ayrı bir sabit vardı ve "Android'de Modal kendi
 * penceresini adjustResize ile daraltır" varsayıyordu. Kenardan kenara çizimde Modal penceresi de daralmaz: PIN kutusu ve
 * "Geçiş Yap" klavyenin altında kalıyordu (S-242.2'de yalnız eşleştirme rehberi düzeltilmişti).
 *
 * Web'de (RNW) Keyboard olayı yayılmaz ve KAV no-op'tur → masaüstü/LAN yüzeyleri etkilenmez.
 *
 * ⚠️ HASTA GÜVENLİĞİ: klavye açıkken ACİL DURDUR GİZLENMEZ; kabuk düğmeyi klavyenin ÜSTÜNE taşır
 * (sahip kararı 2026-09-04). `yukseklik` bunun için vardır.
 */
import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/** Kabuğun sayfaları (AppShell içeriği) için KAV davranışı. */
export const KAV_BEHAVIOR_PENCERE: "padding" | undefined = Platform.OS === "web" ? undefined : "padding";

export interface KlavyeDurumu {
  acik: boolean;
  /** Klavyenin kapladığı yükseklik (px). Web'de her zaman 0. */
  yukseklik: number;
}

/** Klavye zaten açıkken çizilen parça da onu bilir (GE-3): yalnız sonraki haberi beklerse ACİL DURDUR klavyenin altında kalırdı. */
const simdiki = (): KlavyeDurumu => Platform.OS !== "web" && Keyboard.isVisible()
  ? { acik: true, yukseklik: Math.round(Keyboard.metrics()?.height ?? 0) } : { acik: false, yukseklik: 0 };

/** Klavye açık mı ve ne kadar yer kaplıyor? (native; web'de sabit kapalı) */
export function useKeyboard(): KlavyeDurumu {
  const [durum, setDurum] = useState<KlavyeDurumu>(simdiki);

  useEffect(() => {
    if (Platform.OS === "web") return; // RNW Keyboard olayı yaymaz → abone olma
    const gosterOlay = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const gizleOlay = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const acilis = Keyboard.addListener(gosterOlay as "keyboardDidShow", (e) =>
      setDurum({ acik: true, yukseklik: Math.round(e?.endCoordinates?.height ?? 0) })
    );
    const kapanis = Keyboard.addListener(gizleOlay as "keyboardDidHide", () =>
      setDurum({ acik: false, yukseklik: 0 })
    );
    return () => {
      acilis.remove();
      kapanis.remove();
    };
  }, []);

  return durum;
}
