// Author: mertaygn, cglrgrkn
/**
 * UX-052 (INC-B-36, K-G5b2-11) — ev sahibi hayvan SEÇMEDEN de uygulamanın ne yapabildiğini görür: yüz · ses · belirti kartları.
 *
 * Kart ANALİZ BAŞLATMAZ: hasta kapısı (PatientGate — sonuç hayvan adıyla yazılır) aynen geçerlidir. Karta dokununca hayvan seçimi
 * kartın İÇİNDE açılır (`OrnekSecici` — kapsam / kimlik kuralının TEK KAYNAĞI); seçim yapılınca değerlendirme ekranı gelir.
 * DA-18 (INC-B-43 PLT-4): açık kart `onKart` ile bildirilir → değerlendirme ekranı dokunulan bölümle başlar (ses / belirti kartından
 * gelen de hep yüz fotoğrafını görüyordu).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { OrnekSecici } from "@/components/domain/PatientGate";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";

export type TanitimKarti = "yuz" | "ses" | "belirti";

export function EvSahibiTanitimKartlari({ onKart }: { onKart: (kart: TanitimKarti | null) => void }) {
  const { t } = useTranslation();
  const [acik, setAcik] = useState<TanitimKarti | null>(null);
  useEffect(() => { onKart(acik); }, [acik, onKart]);
  const kartlar: { id: TanitimKarti; baslik: string; aciklama: string }[] = [
    { id: "yuz", baslik: t("ai.hayvanSahibi.yuzBaslik"), aciklama: t("ai.tanitim.yuz.aciklama") },
    { id: "ses", baslik: t("ai.tanitim.ses.baslik"), aciklama: t("ai.tanitim.ses.aciklama") },
    { id: "belirti", baslik: t("ai.tanitim.belirti.baslik"), aciklama: t("ai.tanitim.belirti.aciklama") },
  ];
  return (
    <View style={styles.kutu} testID="ev-sahibi-tanitim">
      <Text style={styles.baslik} accessibilityRole="header">{t("ai.hayvanSahibi.nasilGenel")}</Text>
      <Text style={styles.ipucu}>{t("ai.tanitim.ipucu")}</Text>
      {kartlar.map((k) => (
        <View key={k.id} style={styles.kart} testID={`tanitim-${k.id}`}>
          <TouchableOpacity
            style={styles.kartDugme}
            onPress={() => setAcik((a) => (a === k.id ? null : k.id))}
            accessibilityRole="button"
            accessibilityState={{ expanded: acik === k.id }}
            accessibilityLabel={k.baslik}
            accessibilityHint={t("ai.tanitim.ipucu")}
          >
            <Text style={styles.kartBaslik}>{k.baslik}</Text>
            <Text style={styles.ipucu}>{k.aciklama}</Text>
          </TouchableOpacity>
          {acik === k.id ? <OrnekSecici onKapat={() => setAcik(null)} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  kutu: { gap: spacing.sm, marginTop: spacing.lg },
  baslik: { color: colors.text, fontSize: rf(20), fontWeight: "800" },
  ipucu: { color: colors.textMuted, fontSize: rf(13), lineHeight: rf(19) },
  kart: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  kartDugme: { minHeight: touch.min, justifyContent: "center", gap: rs(4) },
  kartBaslik: { color: colors.text, fontSize: rf(16), fontWeight: "700" },
});
