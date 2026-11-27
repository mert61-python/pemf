// Author: mertaygn, cglrgrkn
/**
 * "Eşleşmiş cihazlar" kartı — LE1 (istem 68 · sahip Y329): klinik ağında yetkili erişim YALNIZ eşleştirilmiş cihaza; eşleştirmeyi
 * iptal yolu CİHAZIN KENDİ EKRANINDA. Ayarlar onu yalnız backend bu makinedeyken (`backendBuMakinede()`) çizer; backend de liste ve
 * kaldırma uçlarını yalnız loopback'ten kabul eder (telefon kendi ya da başkasının eşleştirmesini yönetemez).
 *
 * Kaldırılan cihazın anahtarı sunucuda ANINDA geçersiz olur; o cihaz yeniden kod girmeden hasta verisine ulaşamaz. ACİL DURDUR her
 * cihazdan anahtarsız çalışmaya devam eder (metin bunu söyler — Ö.4-Y8). Liste alınamazsa sessiz kalınmaz: eylem söyleyen ileti.
 */
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { MonitorSmartphone } from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { apiGet, apiPost } from "@/services/apiClient";
import { useToast } from "@/components/ui/ToastProvider";

export interface EslesmisCihaz {
  kimlik: string;
  ad: string;
  tarih: string;
}

export function EslesmisCihazlarKarti() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [cihazlar, setCihazlar] = useState<EslesmisCihaz[] | null>(null);
  const [hata, setHata] = useState(false);
  const [mesgul, setMesgul] = useState("");

  const yukle = useCallback(async () => {
    const r = await apiGet<{ cihazlar?: EslesmisCihaz[] } | null>("/auth/eslesmis-cihazlar", null, { silent: true });
    if (!r || !Array.isArray(r.cihazlar)) {
      setHata(true);
      return;
    }
    setHata(false);
    setCihazlar(r.cihazlar);
  }, []);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const kaldir = async (c: EslesmisCihaz) => {
    setMesgul(c.kimlik);
    const r = await apiPost<{ ok?: boolean } | null>(
      "/auth/eslesmis-cihazlar/" + encodeURIComponent(c.kimlik) + "/kaldir",
      {},
      null,
      { silent: true },
    );
    setMesgul("");
    if (r?.ok) {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirildi"), "success");
    } else {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirilamadi"), "error");
    }
    await yukle();
  };

  return (
    <Card style={styles.card}>
      <View style={styles.baslikSatiri}>
        <MonitorSmartphone color={colors.primary} size={20} />
        <Text style={styles.baslik}>{t("ayarlar.eslesmisCihazlar.baslik")}</Text>
      </View>
      <Text style={styles.aciklama}>{t("ayarlar.eslesmisCihazlar.aciklama")}</Text>
      {hata ? (
        <Text style={styles.hata} testID="eslesmis-hata">{t("ayarlar.eslesmisCihazlar.listeAlinamadi")}</Text>
      ) : cihazlar && cihazlar.length === 0 ? (
        <Text style={styles.aciklama} testID="eslesmis-bos">{t("ayarlar.eslesmisCihazlar.bos")}</Text>
      ) : (
        (cihazlar ?? []).map((c) => (
          <View key={c.kimlik} style={styles.satir} testID={`eslesmis-${c.kimlik}`}>
            <View style={styles.satirMetin}>
              <Text style={styles.ad} numberOfLines={1}>{c.ad || t("ayarlar.eslesmisCihazlar.adsiz")}</Text>
              <Text style={styles.tarih}>{t("ayarlar.eslesmisCihazlar.tarih", { tarih: c.tarih.replace("T", " ") })}</Text>
            </View>
            <TouchableOpacity
              style={styles.kaldir}
              onPress={() => void kaldir(c)}
              disabled={mesgul === c.kimlik}
              accessibilityRole="button"
              accessibilityLabel={t("ayarlar.eslesmisCihazlar.kaldirEtiketi", { ad: c.ad || t("ayarlar.eslesmisCihazlar.adsiz") })}
              testID={`eslesmis-kaldir-${c.kimlik}`}
            >
              <Text style={styles.kaldirMetni}>{t("ayarlar.eslesmisCihazlar.kaldir")}</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md, gap: spacing.sm },
  baslikSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  baslik: { fontSize: typography.subtitle, fontWeight: "700", color: colors.text },
  aciklama: { fontSize: typography.caption, color: colors.textMuted },
  hata: { fontSize: typography.caption, color: colors.danger },
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  satirMetin: { flex: 1 },
  ad: { fontSize: typography.body, fontWeight: "600", color: colors.text },
  tarih: { fontSize: typography.caption, color: colors.textMuted },
  kaldir: {
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  kaldirMetni: { color: colors.danger, fontWeight: "700" },
});
