// Author: mertaygn, cglrgrkn
/**
 * GEÇMİŞ — B4 KABUĞU (istem 136 G5b-1a; taslak `ZINCIR\ux\taslak\ux3\seans-gecmisi-ideal`: "Seanslar · yapay zekâ sonuçları tek yerde").
 * ====================================================================================================================================
 * Menüde TEK öğe (UX-072 menü 10 → 6): eski "Seans Geçmişi" (`history`) ve "AI Geçmişi" (`ai_history`) rotaları burada sekme oldu.
 * Bu dosya YALNIZ kabuktur: sekme çubuğu + seçili sekmenin MEVCUT ekranı (`TreatmentHistoryScreen` / `AiHistoryScreen` aynen) —
 * liste + ayrıntı içeriği D:G5b-4b'de.
 *
 * ⚠️ ERİŞİM burada DEĞİL: sekmeler `config/access` `gecmisSekmeleri(mod)`'dan (TEK KAYNAK) — ev sahibinde YALNIZ yapay zekâ sekmesi
 * (seans / cihaz kaydı SIZMAZ; eski rota tablosunda pet_owner "history"e erişemiyordu). Tek sekmede çubuk çizilmez (ev sahibinin ekranı
 * eskisi gibi doğrudan yapay zekâ geçmişi). Kapı: `screens/__tests__/GecmisScreen.B4.kabuk.test.tsx`.
 * Seçili sekme ekran içi durumdur (rota / sekme değişince sıfırlanır — kalıcı DEĞİL, "profil seçimi kalıcı değil" ilkesi).
 */
import { Suspense, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useUserMode } from "@/context/UserModeContext";
import { useAppNav } from "@/context/AppNavContext";
import { gecmisSekmeleri, type GecmisSekmesi } from "@/config/access";
import { tembelEkranlar } from "@/tembelEkranlar";
import { lazyScreen } from "@/utils/lazyScreen";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";

// İçerik ekranları TEMBEL (audit B-6.1 — eskiden PemfApp'te; fabrikalar `tembelEkranlar`'da AYNEN).
const TreatmentHistoryScreen = lazyScreen(tembelEkranlar.TreatmentHistoryScreen);
const AiHistoryScreen = lazyScreen(tembelEkranlar.AiHistoryScreen);

export function GecmisScreen() {
  const { t } = useTranslation();
  const { userMode } = useUserMode();
  const sekmeler = gecmisSekmeleri(userMode);
  // INC-A-40 X-2: tek kullanımlık açılış sekmesi isteği (Ana Ekran "Son analizler › Tümü" → Analizler); okunur ve temizlenir.
  const { gecmisIstegiOku, gecmisSekmesiIste } = useAppNav();
  const [secili, setSecili] = useState<GecmisSekmesi | null>(() => gecmisIstegiOku?.() ?? null);
  useEffect(() => {
    gecmisSekmesiIste?.(null);
  }, [gecmisSekmesiIste]);
  // Seçim profilin sekmeleri içinde değilse (profil yerinde değişti) ilk sekmeye düşer — erişilemeyen sekme ÇİZİLMEZ.
  const etkin: GecmisSekmesi | undefined = secili && sekmeler.includes(secili) ? secili : sekmeler[0];
  const etiket = (s: GecmisSekmesi): string =>
    s === "seanslar"
      ? t("kabuk.gecmis.seanslar")
      : userMode === "researcher"
        ? t("kabuk.gecmis.analizler")
        : t("kabuk.gecmis.yapayZeka");

  return (
    <View style={styles.kap} testID="gecmis-ekrani">
      {sekmeler.length > 1 ? (
        <View style={styles.sekmeler} accessibilityRole="tablist" accessibilityLabel={t("kabuk.gecmis.sekmeler")} testID="gecmis-sekmeler">
          {sekmeler.map((s) => {
            const acik = s === etkin;
            return (
              <Pressable
                key={s}
                testID={`gecmis-sekme-${s}`}
                onPress={() => setSecili(s)}
                accessibilityRole="tab"
                accessibilityState={{ selected: acik }}
                accessibilityLabel={etiket(s)}
                style={[styles.sekme, acik && styles.sekmeAcik]}
              >
                <Text style={[styles.sekmeYazi, acik && styles.sekmeYaziAcik]} numberOfLines={2}>
                  {etiket(s)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <Suspense fallback={<View style={styles.bekle}><ActivityIndicator size="large" color={colors.primary} /></View>}>
        {etkin === "seanslar" ? <TreatmentHistoryScreen /> : null}
        {etkin === "yapayZeka" ? <AiHistoryScreen /> : null}
      </Suspense>
    </View>
  );
}

const styles = StyleSheet.create({
  kap: { flex: 1, gap: spacing.md },
  sekmeler: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    padding: spacing.xs,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  sekme: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.lg,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: radius.md,
    flexShrink: 1,
  },
  sekmeAcik: { backgroundColor: colors.primaryStrong },
  sekmeYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "600", textAlign: "center" },
  sekmeYaziAcik: { color: colors.white },
  bekle: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: spacing.xl },
});
