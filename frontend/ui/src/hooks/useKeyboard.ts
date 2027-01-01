// Author: mertaygn, cglrgrkn
/**
 * KLAVYE DURUMU + KeyboardAvoidingView davranışı — tek kaynak  [S4, 2026-09-04 denetimi]
 * =====================================================================================
 * ÖLÇÜLEN DURUM: `KeyboardAvoidingView` uygulamada YALNIZ AuthScreen'de vardı (grep). Hasta formu,
 * seans gözlem notu, CKD formu (14 alan), ayarlar ve bobin parametrelerinde klavye açılınca
 * odaklanılan giriş ve onun "Kaydet/Başlat" düğmesi klavyenin altında kalıyordu.
 *
 * TEK DAVRANIŞ, TEK KAYNAK: KAV_BEHAVIOR_PENCERE — ekranlar da RN `Modal` içindekiler de. iOS'ta ve Android 11+ (API 30)
 * kenardan kenara (edge-to-edge) pencerede alan klavyeyle DARALMAZ → 'padding' gerekir.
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

/** Ekranlar (AppShell içeriği, Auth) ve RN `Modal` pencereleri için KAV davranışı. */
export const KAV_BEHAVIOR_PENCERE: "padding" | undefined =
  Platform.OS === "ios"
    ? "padding"
    : Platform.OS === "android" && typeof Platform.Version === "number" && Platform.Version >= 30
      ? "padding"
      : undefined;

export interface KlavyeDurumu {
  acik: boolean;
  /** Klavyenin kapladığı yükseklik (px). Web'de her zaman 0. */
  yukseklik: number;
}

/** Klavye açık mı ve ne kadar yer kaplıyor? (native; web'de sabit kapalı) */
export function useKeyboard(): KlavyeDurumu {
  const [durum, setDurum] = useState<KlavyeDurumu>({ acik: false, yukseklik: 0 });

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
