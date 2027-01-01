// Author: mertaygn, cglrgrkn
/**
 * Üst çubukta süren seansın kalan süresi (sahip onayı, tasarım s. 177 öneri 3): Hastalar, Geçmiş ya da Ayarlar'da gezerken de görünür,
 * dokununca Seans ekranı açılır. ACİL DURDUR'un yerine GEÇMEZ. Süre seans kartıyla ve AI Pro paneliyle aynı işlevden (`useSessionClock`);
 * canlı durum eskiyse ya da cihaz kilitliyse sayı yazılmaz, AI Pro duraklarken süre durur ve durduğunu söyler.
 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Pause } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { useSessionClock } from "@/hooks/useSessionClock";
import { inResearchProfile } from "@/services/activeProfile";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { clockText } from "@/utils/clockText";
import { liveSessionPatient } from "@/utils/liveSession";

export function SessionChip({ compact, onPress }: { /** Telefon: yalnız süre; ad sesli okumada kalır. Duraklayınca «süre durdu» altına iner → çip genişleyip ekranın adını bölmez (YENİ-B12). */ compact: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { snapshot } = useLiveData();
  const clock = useSessionClock();
  if (snapshot.activeTreatment?.isActive !== true) return null;

  const stale = clock === null;
  const paused = clock?.ticking === false;
  const left = clock === null ? null : clock.remainingSec === null ? t("seans.kart.suresiz") : t("kabuk.seansCipi.kalan", { sure: clockText(clock.remainingSec) });
  const time = left !== null && paused ? t("kabuk.seansCipi.durdu", { sure: left }) : left;
  const name = liveSessionPatient(snapshot).name || (inResearchProfile() ? t("seans.kart.aktifSeansArastirma") : t("seans.kart.aktifSeans"));
  const full = `${name} · ${time ?? t("kabuk.seansCipi.dogrulanamadi")}`;
  return (
    <Pressable
      onPress={onPress}
      style={[s.chip, stale && s.stale]}
      accessibilityRole="button"
      accessibilityLabel={full}
      accessibilityHint={t("kabuk.seansCipi.ipucu")}
      testID="kabuk-seans-cipi"
    >
      {paused && !compact ? <Pause color={colors.warn} size={s.time.fontSize} /> : <View style={[s.dot, (stale || paused) && s.dotStale]} />}
      {compact ? null : <Text style={s.name} numberOfLines={1}>{`${name} ·`}</Text>}
      <View style={s.lines}>
        <Text style={s.time} numberOfLines={1} maxFontSizeMultiplier={1.1}>{(compact ? left : time) ?? "—"}</Text>
        {paused && compact ? <Text style={s.paused} numberOfLines={1} maxFontSizeMultiplier={1.1}>{t("kabuk.seansCipi.sureDurdu")}</Text> : null}
      </View>
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    chip: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: d.space.sm, minHeight: d.control.min, paddingHorizontal: d.space.md, borderRadius: radius.control, borderWidth: 1, borderColor: colors.accent },
    stale: { borderColor: colors.warnLine },
    dot: { width: d.space.sm + 1, height: d.space.sm + 1, borderRadius: radius.pill, backgroundColor: colors.accent },
    dotStale: { backgroundColor: colors.warn },
    name: { flexShrink: 1, color: colors.text, fontSize: d.type.small + 1 },
    lines: { flexShrink: 1 },
    paused: { color: colors.text, fontSize: d.type.small },
    time: { color: colors.text, fontSize: d.type.small + 1, fontWeight: "700", fontVariant: ["tabular-nums"] },
  });
