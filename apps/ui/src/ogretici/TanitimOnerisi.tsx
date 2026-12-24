// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — İLK AÇILIŞ ÖNERİSİ (senaryo §1 şart 5): profil seçildikten sonra tek kart "2 dakikalık tanıtım? [Başla] [Sonra]".
 * Yalnız oynatılacak bölüm varken, bu profilde hiçbir bölüm görülmemişken ve öneri kapatılmamışken (profil başına kayıt). GERÇEK kart
 * sürerken / mandal kuruluyken [Başla] SOLUK + nedeni ("Seans bitince açılır") — tanıtım açılmaz (şart 2, kabul (3)). [Başla] ilk açılış
 * olduğu için DIL-3 dil sorusuyla başlar. Yeri: ilk açılış sırasının TEK yeri `PemfApp` (UX-020 → bu kart).
 */
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/Card";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";
import { useOgretici } from "@/ogretici/OgreticiContext";

export function TanitimOnerisi() {
  const { t } = useTranslation();
  const o = useOgretici();
  if (!o || !o.oneriGoster) return null;
  const engelli = o.engel !== null;
  return (
    <View style={styles.kap} testID="ogretici-oneri">
    <Card style={styles.kart}>
      <Text style={styles.baslik}>{t("ogretici.oneri.baslik")}</Text>
      <Text style={styles.aciklama}>{t("ogretici.oneri.aciklama")}</Text>
      {engelli ? (
        <Text style={styles.engel} testID="ogretici-oneri-engel">
          {o.engel === "mandal" ? t("ogretici.engel.mandal") : t("ogretici.engel.gercekSuruyor")}
        </Text>
      ) : null}
      <View style={styles.satir}>
        <TouchableOpacity style={[styles.birincil, engelli && styles.soluk]} disabled={engelli} testID="ogretici-oneri-basla"
          accessibilityRole="button" accessibilityState={{ disabled: engelli }} onPress={() => o.baslat(undefined, { ilkAcilis: true })}>
          <Text style={styles.birincilYazi}>{t("ogretici.oneri.basla")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.ikincil} onPress={o.oneriyiKapat} accessibilityRole="button" testID="ogretici-oneri-sonra">
          <Text style={styles.ikincilYazi}>{t("ogretici.oneri.sonra")}</Text>
        </TouchableOpacity>
      </View>
    </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  kap: { width: "100%", maxWidth: 520, alignSelf: "center", marginBottom: spacing.md },
  kart: { gap: spacing.sm },
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  aciklama: { color: colors.textMuted, fontSize: typography.body },
  engel: { color: colors.warning, fontSize: typography.body, fontWeight: "700" },
  satir: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  birincil: { minHeight: touch.min, paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: "#6d28d9", justifyContent: "center" },
  birincilYazi: { color: colors.white, fontWeight: "800", fontSize: typography.body },
  soluk: { opacity: 0.45 },
  ikincil: { minHeight: touch.min, paddingHorizontal: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  ikincilYazi: { color: colors.textMuted, fontWeight: "700", fontSize: typography.body },
});
