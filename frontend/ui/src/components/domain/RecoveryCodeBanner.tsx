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
 * Bant, operatör "makine dışına kopyaladım" diyene kadar KALICI kalır (KALICI kapatma YOK; tek erteleme UX-066 "Sonra hatırlat" —
 * yalnız bu açılış): bu, ertelenirse maliyeti tüm klinik geçmişi olan tek seferlik bir iştir.
 *
 * ⚠️ HASTA GÜVENLİĞİ: donanım çalışırken gösterilmez — bobinler hastanın üzerindeyken operatörün
 * ekranını yönetimsel bir uyarıyla bölmek kabul edilemez (MobileUpdateBanner ile aynı ilke).
 * D5.08 (B-6.14): ölçü TEK KAYNAK `useDonanimCalisiyor` (seans VEYA çalışan bobin). Eskiden yalnız
 * `activeTreatment.isActive` bakılıyordu → seanssız sürülen bobin (AI Pro, bobin paneli) varken bant çiziliyordu.
 *
 * GY-B1 / GY-B2 (Y337 · istem 61 5b): "Kodu göster" YALNIZ cihazın kendi ekranında (backend bu makinede — sunucu da kodu yalnız
 * loopback'e verir); telefon / LAN ekranı yalnız "cihazın kendi ekranını kullanın" der. "Kaydettim" artık yalnız beyan değil:
 * doğrulama penceresi kodun rastgele bir grubunu yeniden yazdırır — yanlışsa bant KALIR (`RecoveryCodeModal`).
 *
 * UX-066 (+096) · UX-097 (Y562 karar 7, istem 136 G5-K): GÜVENLİK UYARISI KALIR, yeri ve dili değişti. Cihazın kendi ekranında bant
 * yalnız Ana Ekran + Ayarlar'da (Kontrol / Teşhis düğmelerini örtmez), dil sade, dosya yolu yalnız "Göster" penceresinde; "Sonra
 * hatırlat" yalnız BU açılış için gizler (kalıcı kapatma YOK — yeniden açılışta geri gelir). Telefon / LAN ekranında tek satır
 * ("Bilgisayarda bekleyen güvenlik işi var ›", dokununca açıklama + "Kaydettim"); kabuk onu içerikte çizer → kaydırmayla gider;
 * klavye açıkken satır gizli (UX-097: kutu + alanlar görünür kalır).
 * INC-A-3 (Y562 karar 7 (a), erken inceleme A-G5K-1 / 5 / 9 · A-PLT-2 / 7): satır HER PROFİLDE (ev sahibinde de — sahip "ev sahibinde hiç"
 * seçeneğini REDDETTİ) · klavye açıkken AÇIK doğrulama penceresi sökülmez (yazılan grup kaybolmazdı) · satır metni kırpılmaz (büyük yazı /
 * İngilizce iki satıra iner) · "Sonra hatırlat" erişilebilir adıyla ne yaptığını söyler.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ShieldAlert } from "lucide-react-native";

import { RecoveryCodeModal, type KurtarmaKipi } from "@/components/domain/RecoveryCodeModal";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import type { RouteKey } from "@/types/domain";
import { useTranslation } from "react-i18next";

interface KurtarmaDurumu {
  warn?: boolean;
  codeFilePath?: string;
}

/** UX-066: cihazın kendi ekranında bandın göründüğü rotalar. */
const BANT_ROTALARI: ReadonlySet<RouteKey> = new Set<RouteKey>(["dashboard", "settings"]);

export function RecoveryCodeBanner({ rota, klavyeAcik = false }: {
  /** Kabuğun etkin rotası — cihazın kendi ekranında bant yalnız Ana Ekran + Ayarlar'da (verilmezse rota kısıtı yok). */
  rota?: RouteKey;
  /** UX-097: telefon / LAN ekranında klavye açıkken satır gizli (açık doğrulama penceresi KALIR — INC-A-3). */
  klavyeAcik?: boolean;
}) {
  const { t } = useTranslation();
  const donanimCalisiyor = useDonanimCalisiyor();
  // UX-106: ACİL DURDUR mandalı kuruluyken ikinci uyarı bandı yok (ekranın yarısını iki uyarı dolduruyordu); mandal kalkınca geri gelir.
  const mandalKurulu = useLiveData().snapshot?.estopMandali?.aktif === true;
  const [durum, setDurum] = useState<KurtarmaDurumu | null>(null);
  const [kip, setKip] = useState<KurtarmaKipi | null>(null);
  const [ertelendi, setErtelendi] = useState(false);
  const [satirAcik, setSatirAcik] = useState(false);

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

  if (!durum?.warn || donanimCalisiyor || mandalKurulu || ertelendi) return null;
  const ekranda = backendBuMakinede();
  const pencere = (
    <RecoveryCodeModal kip={kip} onKapat={kapat} onDogrulandi={dogrulandi} dosyaYolu={durum.codeFilePath || "KURTARMA-KODU.txt"} />
  );
  // BG53: cihazın ekranında ilk iş kodu GÖRMEK → parlak düğme «Göster»; «Kaydettim» orada ikincil, telefonda (kod gösterilmez) tek düğme.
  const kaydettim = (
    <TouchableOpacity style={ekranda ? styles.btnIkincil : styles.btn} onPress={() => setKip("dogrula")}
      accessibilityRole="button"
      accessibilityLabel={t("bant.kurtarma.onayEtiketi")}>
      <Text style={ekranda ? styles.btnIkincilText : styles.btnText}>{t("bant.kurtarma.kaydettim")}</Text>
    </TouchableOpacity>
  );

  if (!ekranda) {
    // INC-A-17: pencere iki durumda da AYNI konumda (parçanın 2. çocuğu) — klavye açılınca yalnız satır kalkar; kök öğe değişseydi React
    // pencereyi söküp yeniden takar, yazılan grup silinir ve sunucudan yeni soru istenirdi (INC-A-3 etkisiz kalırdı).
    return (
      <>
        {!klavyeAcik && (
          <View style={styles.satirKap} testID="kurtarma-telefon-satiri">
            <Pressable style={styles.satir} onPress={() => setSatirAcik((a) => !a)} accessibilityRole="button"
              accessibilityState={{ expanded: satirAcik }}>
              <ShieldAlert color={colors.warning} size={rs(14)} />
              <Text style={styles.satirMetin}>{t("bant.kurtarma.telefonSatiri")}</Text>
            </Pressable>
            {satirAcik ? (
              <View style={styles.satirGovde}>
                <Text style={styles.alt}>{`${t("bant.kurtarma.aciklamaSade")}\n${t("bant.kurtarma.ekranUyarisi")}`}</Text>
                {kaydettim}
              </View>
            ) : null}
          </View>
        )}
        {pencere}
      </>
    );
  }

  if (rota && !BANT_ROTALARI.has(rota)) return null;
  return (
    <View style={styles.bant} accessibilityRole="alert">
      <ShieldAlert color={colors.warning} size={rs(16)} />
      <View style={{ flex: 1, minWidth: rs(180) }}>
        <Text style={styles.baslik}>{t("bant.kurtarma.baslik")}</Text>
        <Text style={styles.alt}>{t("bant.kurtarma.aciklamaSade")}</Text>
      </View>
      <View style={styles.dugmeler}>
        <TouchableOpacity style={styles.btn} onPress={() => setKip("goster")} accessibilityRole="button"
          accessibilityLabel={t("bant.kurtarma.koduGosterEtiketi")}>
          <Text style={styles.btnText}>{t("bant.kurtarma.koduGoster")}</Text>
        </TouchableOpacity>
        {kaydettim}
        <TouchableOpacity style={styles.btnIkincil} onPress={() => setErtelendi(true)} accessibilityRole="button"
          accessibilityLabel={t("bant.kurtarma.sonraHatirlatEtiketi")}>
          <Text style={styles.btnIkincilText}>{t("bant.kurtarma.sonraHatirlat")}</Text>
        </TouchableOpacity>
      </View>
      {pencere}
    </View>
  );
}

const styles = StyleSheet.create({
  bant: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm,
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
  dugmeler: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // UX-096: telefon satırı — içerikte, tek satır (sığmazsa iki satır — INC-A-3), 44 px dokunma hedefi.
  satirKap: { borderWidth: 1, borderColor: colors.warning, borderRadius: radius.md, backgroundColor: colors.panel },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: touch.min, paddingHorizontal: spacing.md },
  satirMetin: { flex: 1, color: colors.text, fontSize: rf(12), fontWeight: "700" },
  satirGovde: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
});
