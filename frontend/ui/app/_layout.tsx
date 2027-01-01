// I18N-0: dil katmanı İLK içe aktarılır — senkron başlar, ilk karede metin hazır (bkz. src/i18n/index.ts).
import "@/i18n";
import "@/touchDispatch";
import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createSecondFingerStop } from "@/components/ui/secondFingerStop";
import { watchStopsBehindWindows } from "@/components/ui/stopBehindWindow";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { MobileUpdateGate } from "@/components/domain/MobileUpdateGate";
import { colors } from "@/theme/tokens";
import { applyTextDefaults } from "@/theme/fonts";
// NOT (P0 audit 2026-06-28): offlineDb.ts kaldirildi — hasta PII'sini DUZ-METIN Supabase
// 'patients' tablosuna (gate/device_id/RLS yok) push/pull eden olu/paralel yoldu (KVKK ihlali).
// Aktif hasta yolu backend /api/patients (yerel SQLCipher). Burada artik bulut-sync YOK.

// Her yazı telefonda / bilgisayarda seçili olan yazı tipiyle çizilir, büyütme sınırlıdır. Yüklenecek yazı tipi yok: ilk kare beklemez (Y871).
applyTextDefaults();

const isWeb = Platform.OS === "web";
// SHP-9 (f): açık renkli kaydırma çubuğu koyu temada sırıtıyordu → web'de belge kökü koyu renk şeması (kaydırma çubuğu + yerli denetimler).
// Dışa aktarılan sayfa bunu ilk karede zaten bildirir (scripts/postexport-web.js); bu kol geliştirme sunucusu ve öteki yollar için.
if (isWeb && typeof document !== "undefined" && document.documentElement) {
  document.documentElement.style.colorScheme = "dark";
  // Yer tutucu rengi verilmeyen kutularda (66 kutunun 40'ı) yer tutucu, yazılmış değerle AYNI beyazdı: boş "Nabız" kutusu dolu sanılıyordu.
  // react-native-web rengi bu değişkenden okur; kutunun kendi `placeholderTextColor`u varsa o geçerlidir.
  document.documentElement.style.setProperty("--placeholderTextColor", colors.textMuted);
}

/** Başka parmak ekrandayken ikinci parmakla durdurma; tarayıcı her parmağı kendi öğesine yollar, orada gerekmez. */
const secondFinger = isWeb ? undefined : createSecondFingerStop();

export default function RootLayout() {
  useEffect(() => (isWeb ? watchStopsBehindWindows() : undefined), []);
  return (
    <SafeAreaProvider {...secondFinger}>
      <ToastProvider>
        {/* YH-A4: web onay / uyarı pencereleri UYGULAMANIN İÇİNDE (tarayıcı yerlisi "127.0.0.1:8000 şunu diyor:" değil). */}
        <ApprovalDialogProvider>
          <StatusBar style="light" />
          {/* AÇILIŞ KAPISI (2026-08-16 sahip isteği): Android'de önce güncelleme kontrolü, SONRA
              açılış ve kullanım. Kapı `<Stack/>`in ÜSTÜNDE durur → hiçbir rota (login dahil)
              kontrol bitmeden çizilmez. Web/iOS'ta hiç kapanmaz. Ayrıntı + güvenlik sınırları:
              MobileUpdateGate başlığı. */}
          <MobileUpdateGate>
            <Stack screenOptions={{ headerShown: false }} />
          </MobileUpdateGate>
        </ApprovalDialogProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}
