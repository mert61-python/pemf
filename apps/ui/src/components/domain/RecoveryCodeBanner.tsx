// Author: mertaygn, cglrgrkn
/**
 * KURTARMA KODU BANDI (2026-08-09 denetimi, ENGEL).
 *
 * Hasta kayıtları SQLCipher ile şifreli ve anahtar bu MAKİNEYE bağlı (DPAPI). Anakart/disk
 * ölürse — off-site yedek olsa bile — yedekler açılamaz. Bunun tek çaresi `KURTARMA-KODU.txt`
 * dosyasındaki 150-bit koddur.
 *
 * ⚠️ ASIL SORUN ŞUYDU: kod üretiliyor, dosyaya yazılıyor ve YALNIZCA log'a bir uyarı düşüyordu.
 * Veteriner log okumaz. Kod da şifreli veritabanıyla AYNI diskte duruyor → disk ölürse ikisi de
 * gider. Yani kurtarma mekanizması vardı ama operatör varlığını hiç öğrenmediği için pratikte
 * HİÇBİR ŞEY korumuyordu.
 *
 * Bant, operatör "makine dışına kopyaladım" diyene kadar KALICI kalır (kapatma düğmesi YOK):
 * bu, ertelenirse maliyeti tüm klinik geçmişi olan tek seferlik bir iştir.
 *
 * ⚠️ HASTA GÜVENLİĞİ: donanım çalışırken gösterilmez — bobinler hastanın üzerindeyken operatörün
 * ekranını yönetimsel bir uyarıyla bölmek kabul edilemez (MobileUpdateBanner ile aynı ilke).
 * D5.08 (B-6.14): ölçü TEK KAYNAK `useDonanimCalisiyor` (seans VEYA çalışan bobin). Eskiden yalnız
 * `activeTreatment.isActive` bakılıyordu → seanssız sürülen bobin (AI Pro, bobin paneli) varken bant çiziliyordu.
 *
 * GY-B1 / GY-B2 (Y337 · istem 61 5b): "Kodu göster" YALNIZ cihazın kendi ekranında (backend bu makinede — sunucu da kodu yalnız
 * loopback'e verir); telefon / LAN ekranı yalnız "cihazın kendi ekranını kullanın" der. "Kaydettim" artık yalnız beyan değil:
 * doğrulama penceresi kodun rastgele bir grubunu yeniden yazdırır — yanlışsa bant KALIR (`RecoveryCodeModal`).
 */
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ShieldAlert } from "lucide-react-native";

import { RecoveryCodeModal, type KurtarmaKipi } from "@/components/domain/RecoveryCodeModal";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { apiGet } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

interface KurtarmaDurumu {
  warn?: boolean;
  codeFilePath?: string;
}

export function RecoveryCodeBanner() {
  const { t } = useTranslation();
  const donanimCalisiyor = useDonanimCalisiyor();
  const [durum, setDurum] = useState<KurtarmaDurumu | null>(null);
  const [kip, setKip] = useState<KurtarmaKipi | null>(null);

  useEffect(() => {
    let iptal = false;
    void (async () => {
      // `silent`: bu bir bilgilendirmedir; cihaz kapalıyken hata balonu çıkarmamalı.
      const r = await apiGet<KurtarmaDurumu | null>("/system/recovery-status", null, { silent: true });
      if (!iptal && r) setDurum(r);
    })();
    return () => { iptal = true; };
  }, []);

  const kapat = useCallback(() => setKip(null), []);
  const dogrulandi = useCallback(() => { setKip(null); setDurum({ warn: false }); }, []);

  if (!durum?.warn || donanimCalisiyor) return null;
  const ekranda = backendBuMakinede();

  return (
    <View style={styles.bant} accessibilityRole="alert">
      <ShieldAlert color={colors.warning} size={rs(16)} />
      <View style={{ flex: 1 }}>
        <Text style={styles.baslik}>{t("bant.kurtarma.baslik")}</Text>
        <Text style={styles.alt}>
          {t("bant.kurtarma.aciklama")}
          {"\n"}{durum.codeFilePath || "KURTARMA-KODU.txt"}
          {ekranda ? null : `\n${t("bant.kurtarma.ekranUyarisi")}`}
        </Text>
      </View>
      {ekranda ? (
        <TouchableOpacity style={styles.btnIkincil} onPress={() => setKip("goster")} accessibilityRole="button"
          accessibilityLabel={t("bant.kurtarma.koduGosterEtiketi")}>
          <Text style={styles.btnIkincilText}>{t("bant.kurtarma.koduGoster")}</Text>
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity style={styles.btn} onPress={() => setKip("dogrula")}
        accessibilityRole="button"
        accessibilityLabel={t("bant.kurtarma.onayEtiketi")}>
        <Text style={styles.btnText}>{t("bant.kurtarma.kaydettim")}</Text>
      </TouchableOpacity>
      <RecoveryCodeModal kip={kip} onKapat={kapat} onDogrulandi={dogrulandi} />
    </View>
  );
}

const styles = StyleSheet.create({
  bant: { flexDirection: "row", alignItems: "center", gap: spacing.sm,
          backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.warning,
          borderRadius: radius.md, padding: spacing.sm, margin: spacing.sm },
  baslik: { color: colors.text, fontSize: rf(13), fontWeight: "800" },
  alt: { color: colors.textMuted, fontSize: rf(11), marginTop: rs(2), lineHeight: rf(16) },
  btn: { backgroundColor: colors.cyan, borderRadius: radius.md,
         paddingVertical: rs(9), paddingHorizontal: spacing.md, minHeight: touch.min,
         justifyContent: "center" },
  btnText: { color: "#04121F", fontWeight: "800", fontSize: rf(12) },
  btnIkincil: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
                paddingVertical: rs(9), paddingHorizontal: spacing.md, minHeight: touch.min, justifyContent: "center" },
  btnIkincilText: { color: colors.textMuted, fontWeight: "700", fontSize: rf(12) },
});
