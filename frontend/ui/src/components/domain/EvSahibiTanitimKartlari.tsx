// Author: mertaygn, cglrgrkn
/**
 * UX-052 (INC-B-36, K-G5b2-11) — ev sahibi hayvan SEÇMEDEN de uygulamanın ne yapabildiğini görür: yüz · ses · belirti kartları (tasarım
 * s. 112, telefon s. 153).
 *
 * Kart ANALİZ BAŞLATMAZ: hasta kapısı (PatientGate — sonuç hayvan adıyla yazılır) aynen geçerlidir. Karta dokununca hayvan seçimi
 * kartın İÇİNDE açılır (`OrnekSecici` — kapsam / kimlik kuralının TEK KAYNAĞI); seçim yapılınca değerlendirme ekranı gelir.
 * DA-18 (INC-B-43 PLT-4): açık kart `onKart` ile bildirilir → değerlendirme ekranı dokunulan soruyla başlar (ses / belirti kartından
 * gelen de hep yüz fotoğrafını görüyordu).
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AudioLines, ClipboardList, Info, ScanFace, type LucideIcon } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { OrnekSecici } from "@/components/domain/PatientGate";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type TanitimKarti = "yuz" | "ses" | "belirti";

export function EvSahibiTanitimKartlari({ onKart }: { onKart: (kart: TanitimKarti | null) => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [acik, setAcik] = useState<TanitimKarti | null>(null);
  useEffect(() => { onKart(acik); }, [acik, onKart]);
  const kartlar: { id: TanitimKarti; simge: LucideIcon; baslik: string; aciklama: string }[] = [
    { id: "yuz", simge: ScanFace, baslik: t("ai.hayvanSahibi.yuzBaslik"), aciklama: t("ai.tanitim.yuz.aciklama") },
    { id: "ses", simge: AudioLines, baslik: t("ai.tanitim.ses.baslik"), aciklama: t("ai.tanitim.ses.aciklama") },
    { id: "belirti", simge: ClipboardList, baslik: t("ai.tanitim.belirti.baslik"), aciklama: t("ai.tanitim.belirti.aciklama") },
  ];
  return (
    <View style={s.kutu} testID="ev-sahibi-tanitim">
      <View style={s.ust}>
        <Text style={s.baslik} accessibilityRole="header">{t("ai.hayvanSahibi.nasilGenel")}</Text>
        <Text style={s.ipucu}>{t("ai.tanitim.ipucu")}</Text>
      </View>
      <View style={s.kartlar}>
        {kartlar.map(({ id, simge: Simge, baslik, aciklama }) => (
          // Hayvan seçimi açılan kart satırı doldurur (seçici dar sütuna sıkışmaz); ötekiler altına iner.
          <View key={id} style={[s.kart, acik === id && s.kartAcik]} testID={`tanitim-${id}`}>
            <Pressable
              style={[s.dugme, acik === id && s.dugmeAcik]}
              onPress={() => setAcik((a) => (a === id ? null : id))}
              accessibilityRole="button"
              accessibilityState={{ expanded: acik === id }}
              accessibilityLabel={baslik}
              accessibilityHint={t("ai.tanitim.ipucu")}
            >
              <Simge color={colors.accent} size={s.simge.width} strokeWidth={1.75} />
              <View style={s.yazi}>
                <Text style={s.kartBaslik}>{baslik}</Text>
                <Text style={s.aciklama}>{aciklama}</Text>
              </View>
            </Pressable>
            {acik === id ? <OrnekSecici onKapat={() => setAcik(null)} /> : null}
          </View>
        ))}
      </View>
      <View style={s.not}>
        <Info color={colors.textSecondary} size={s.notSimge.width} />
        <Text style={s.notMetni}>{t("ai.hayvanSahibi.kararHekimin")}</Text>
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kutu: { gap: d.layout.gap },
    ust: { gap: d.space.xs },
    baslik: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    ipucu: { color: colors.textSecondary, fontSize: d.type.body },
    kartlar: { flexDirection: d.phone ? "column" : "row", flexWrap: d.phone ? "nowrap" : "wrap", gap: d.layout.gap },
    kart: { flexGrow: 1, flexShrink: 1, flexBasis: d.phone ? "auto" : 240, gap: d.space.md },
    kartAcik: { flexBasis: d.phone ? "auto" : "100%" },
    dugme: {
      flexGrow: 1,
      flexDirection: d.phone ? "row" : "column",
      alignItems: d.phone ? "center" : "flex-start",
      justifyContent: d.phone ? "flex-start" : "center",
      gap: d.phone ? d.space.lg : d.type.figure * 2,
      minHeight: d.phone ? d.control.row : d.type.figure * 9,
      padding: d.phone ? d.space.lg : d.space.xxl,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.panel,
      backgroundColor: colors.surface,
    },
    dugmeAcik: { minHeight: d.control.row, borderColor: colors.accent, backgroundColor: colors.surfaceSelected },
    simge: { width: d.phone ? d.type.figure : Math.round(d.type.figure * 1.5) },
    yazi: { gap: d.phone ? d.space.xs : d.space.md, ...(d.phone ? { flex: 1 } : null) },
    kartBaslik: { color: colors.text, fontSize: d.phone ? d.type.section : d.type.screen, fontWeight: "700" },
    aciklama: { color: colors.textSecondary, fontSize: d.type.body },
    not: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    notSimge: { width: d.type.small + 3 },
    notMetni: { flex: 1, color: colors.textSecondary, fontSize: d.type.small },
  });
