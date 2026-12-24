// Author: mertaygn, cglrgrkn
/**
 * [Gösterim kipi] (INC-A-64 (3), senaryo §9) — profil seçim ekranında. Gösterimin ilk adımının profiliyle açılır; bitince / çıkılınca yeniden
 * bu ekrana dönülür (profil SEÇİLMİŞ sayılmaz). Gerçek cihaz sürerken / kilitliyken soluktur ve nedenini yazar. Oynatılacak adım yoksa çizilmez.
 */
import { Presentation } from "lucide-react-native";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode } from "@/context/UserModeContext";
import { useResponsive } from "@/hooks/useResponsive";
import { engelMetni } from "@/ogretici/engelMetni";
import { gosterimBolumu, gosterimIste } from "@/ogretici/gosterim";
import { useTanitimEngeli } from "@/ogretici/tanitimKarti";
import { installedModes } from "@/services/installedProfiles";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";

export function GosterimDugmesi() {
  const { t } = useTranslation();
  const { setUserMode } = useUserMode();
  const { isCompact } = useResponsive();
  const { gercekSnapshot, snapshot, donanimBelirsiz } = useLiveData();
  const engel = useTanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);
  const gosterim = gosterimBolumu(isCompact ? "telefon" : "masaustu", installedModes());
  if (!gosterim) return null;
  return (
    <View style={styles.kap}>
      <TouchableOpacity style={[styles.dugme, !!engel && styles.soluk]} disabled={!!engel} testID="gosterim-kipi" accessibilityRole="button"
        accessibilityState={{ disabled: !!engel }}
        onPress={() => {
          gosterimIste();
          setUserMode(gosterim.adimlar[0].profil);
        }}>
        <Presentation size={18} color={colors.text} />
        <Text style={styles.yazi}>{t("ogretici.gosterim.dugme")}</Text>
      </TouchableOpacity>
      <Text style={styles.aciklama}>{engel ? engelMetni(t, engel) : t("ogretici.gosterim.aciklama")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  kap: { alignItems: "center", gap: spacing.xs, marginTop: spacing.xl },
  dugme: {
    minHeight: touch.min, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgAlt,
  },
  soluk: { opacity: 0.45 },
  yazi: { color: colors.text, fontSize: typography.body, fontWeight: "700" },
  aciklama: { color: colors.textMuted, fontSize: typography.small, textAlign: "center" },
});
