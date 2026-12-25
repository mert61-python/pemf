// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §1 şart 5 (INC-A-58 (2)) — "Tanıtımlar" listesi: bu profilin bu cihazdaki bölümleri; görülenler işaretli, dokununca oynatılır.
 * Profil menüsünden ve "?" düğmesinden açılır. Gerçek kart çalışırken telefonda pencere kapanır (INC-D-68: RN Modal kabuğun ACİL
 * DURDUR'unu örter) — tanıtım zaten açılamaz. Kısa ekranda liste kayar, [Kapat] her zaman görünür (`ScrollableModalCard`, INC-A-69 (6)).
 */
import { Check } from "lucide-react-native";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";

export function TanitimlarPenceresi({ acik, onKapat }: { acik: boolean; onKapat: () => void }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const goster = useSurusteKapananPencere(acik, onKapat);
  if (!o) return null;
  return (
    <ScrollableModalCard visible={goster} onRequestClose={onKapat} onBackdropPress={onKapat} maxWidth={440} testID="ogretici-liste"
      header={<Text style={styles.baslik}>{t("ogretici.liste.baslik")}</Text>}
      footer={
        <View style={styles.alt}>
          <TouchableOpacity style={styles.kapat} onPress={onKapat} accessibilityRole="button" testID="ogretici-liste-kapat">
            <Text style={styles.kapatYazi}>{t("ortak.kapat")}</Text>
          </TouchableOpacity>
        </View>
      }>
      <Text style={styles.not}>{o.engel ? engelMetni(t, o.engel) : t("ogretici.liste.aciklama")}</Text>
      {o.bolumler.map((b) => {
        const goruldu = o.goruldu.includes(b.id);
        return (
          <TouchableOpacity key={b.id} style={[styles.satir, !!o.engel && styles.soluk]} disabled={!!o.engel} testID={`ogretici-liste-${b.id}`}
            accessibilityRole="button" accessibilityState={{ disabled: !!o.engel }}
            accessibilityLabel={goruldu ? t("ogretici.liste.goruldu", { ad: b.baslik() }) : b.baslik()}
            onPress={() => {
              onKapat();
              o.baslat(b.id);
            }}>
            <Text style={styles.ad}>{b.baslik()}</Text>
            {goruldu ? <Check size={18} color={colors.success} /> : null}
          </TouchableOpacity>
        );
      })}
    </ScrollableModalCard>
  );
}

const styles = StyleSheet.create({
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  not: { color: colors.textMuted, fontSize: typography.body },
  satir: {
    minHeight: touch.min, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
  },
  soluk: { opacity: 0.45 },
  ad: { flex: 1, color: colors.text, fontSize: typography.body, fontWeight: "600" },
  alt: { flexDirection: "row", justifyContent: "flex-end" },
  kapat: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  kapatYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
});
