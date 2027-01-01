// I18N-0: dil katmanı İLK içe aktarılır — senkron başlar, ilk karede metin hazır (bkz. src/i18n/index.ts).
import "@/i18n";
import "@/touchDispatch";
import { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createSecondFingerStop } from "@/components/ui/secondFingerStop";
import { watchStopsBehindWindows } from "@/components/ui/stopBehindWindow";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { MobileUpdateGate } from "@/components/domain/MobileUpdateGate";
import { colors } from "@/theme/tokens";
import { useFonts, INTER_FONTS, applyGlobalInter } from "@/theme/fonts";
// NOT (P0 audit 2026-06-28): offlineDb.ts kaldirildi — hasta PII'sini DUZ-METIN Supabase
// 'patients' tablosuna (gate/device_id/RLS yok) push/pull eden olu/paralel yoldu (KVKK ihlali).
// Aktif hasta yolu backend /api/patients (yerel SQLCipher). Burada artik bulut-sync YOK.

// PREMIUM: tüm Text/TextInput'a global Inter (telefonun sistem fontundan bağımsız profesyonel tipografi).
applyGlobalInter();

// NATIVE: Inter, android/app/src/main/assets/fonts'a GÖMÜLÜ → Text asset'ten çözer (runtime useFonts'a
// gerek yok, yükleme-yarışı yok). Yazılan değer de Inter'dir; yalnız kutunun ÖRNEK yazısı
// bazı telefonlarda sistem tipiyle çizilir → Android'de onu `ExampleInput` kendisi çizer (2.4.5 #2). WEB: gerçek dosya yok → useFonts @font-face ile yükler.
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
  const [fontsLoaded] = useFonts(isWeb ? INTER_FONTS : ({} as any));
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    if (!isWeb) return;
    const t = setTimeout(() => setFallback(true), 4000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => (isWeb ? watchStopsBehindWindows() : undefined), []);
  const ready = !isWeb || fontsLoaded || fallback;
  return (
    <SafeAreaProvider {...secondFinger}>
      <ToastProvider>
        {/* YH-A4: web onay / uyarı pencereleri UYGULAMANIN İÇİNDE (tarayıcı yerlisi "127.0.0.1:8000 şunu diyor:" değil). */}
        <ApprovalDialogProvider>
          <StatusBar style="light" />
          {ready ? (
            // AÇILIŞ KAPISI (2026-08-16 sahip isteği): Android'de önce güncelleme kontrolü, SONRA
            // açılış ve kullanım. Kapı `<Stack/>`in ÜSTÜNDE durur → hiçbir rota (login dahil)
            // kontrol bitmeden çizilmez. Web/iOS'ta hiç kapanmaz. Ayrıntı + güvenlik sınırları:
            // MobileUpdateGate başlığı.
            <MobileUpdateGate>
              <Stack screenOptions={{ headerShown: false }} />
            </MobileUpdateGate>
          ) : (
            <View style={{ flex: 1, backgroundColor: colors.bg }} />
          )}
        </ApprovalDialogProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}
