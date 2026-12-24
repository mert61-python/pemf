// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §1 şart 5 (INC-A-58 (2)) — "Tanıtımlar" listesi: bu profilin bu cihazdaki bölümleri; görülenler işaretli, dokununca oynatılır.
 * Profil menüsünden ve "?" düğmesinden açılır. Gerçek kart çalışırken telefonda pencere kapanır (INC-D-68: RN Modal kabuğun ACİL
 * DURDUR'unu örter) — tanıtım zaten açılamaz.
 */
import { Check } from "lucide-react-native";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/Card";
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
    <Modal visible={goster} transparent animationType="fade" onRequestClose={onKapat}>
      <Pressable style={styles.perde} onPress={onKapat} testID="ogretici-liste-perde">
        <Pressable style={styles.kap} onPress={() => {}} testID="ogretici-liste">
          <Card style={styles.kart}>
            <Text style={styles.baslik}>{t("ogretici.liste.baslik")}</Text>
            <Text style={styles.not}>{o.engel ? engelMetni(t, o.engel) : t("ogretici.liste.aciklama")}</Text>
            <ScrollView style={styles.liste}>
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
            </ScrollView>
            <View style={styles.alt}>
              <TouchableOpacity style={styles.kapat} onPress={onKapat} accessibilityRole="button" testID="ogretici-liste-kapat">
                <Text style={styles.kapatYazi}>{t("ortak.kapat")}</Text>
              </TouchableOpacity>
            </View>
          </Card>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Perde ve kart kabı da dokunulabilir (dışına dokununca kapanır / içine dokunuş yutulur) → dokunma tabanı.
  perde: { flex: 1, minHeight: touch.min, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: spacing.md },
  kap: { width: "100%", maxWidth: 440, minHeight: touch.min, maxHeight: "90%" },
  kart: { gap: spacing.sm },
  baslik: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  not: { color: colors.textMuted, fontSize: typography.body },
  liste: { flexGrow: 0, maxHeight: 420 },
  satir: {
    minHeight: touch.min, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.xs,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
  },
  soluk: { opacity: 0.45 },
  ad: { flex: 1, color: colors.text, fontSize: typography.body, fontWeight: "600" },
  alt: { flexDirection: "row", justifyContent: "flex-end" },
  kapat: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  kapatYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
});
