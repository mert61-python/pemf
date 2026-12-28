// Author: mertaygn, cglrgrkn
/**
 * Üst çubukta süren seansın kalan süresi (sahip onayı, tasarım s. 177 öneri 3): Hastalar, Geçmiş ya da Ayarlar'da gezerken de görünür,
 * dokununca Seans ekranı açılır. ACİL DURDUR'un yerine GEÇMEZ. Süre sunucunun `elapsedSec`inden (`gecenSn`); canlı durum
 * eskiyse ya da cihaz kilitliyse sayı yazılmaz (`RunningSessionStrip` ile aynı kural).
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { gecenSn } from "@/services/ikizKoprusu";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { clockText } from "@/utils/clockText";
import { sessionUnverified } from "@/utils/sessionFreshness";

export function SessionChip({ compact, onPress }: { /** Telefon: yalnız süre; ad sesli okumada kalır. */ compact: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { snapshot, wsConnected, telemetryStale, haveRealData } = useLiveData();
  const session = snapshot.activeTreatment;
  const running = session?.isActive === true;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  if (!running) return null;

  const stale = telemetryStale || !wsConnected || sessionUnverified(snapshot, haveRealData);
  const elapsed = stale ? null : gecenSn(session, Date.now() / 1000);
  const unlimited = !(session.durationSec > 0);
  const time = elapsed === null ? null : unlimited ? t("seans.kart.suresiz") : t("kabuk.seansCipi.kalan", { sure: clockText(session.durationSec - elapsed) });
  const name = snapshot.patient?.name || t("seans.kart.aktifSeans");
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
      <View style={[s.dot, stale && s.dotStale]} />
      {compact ? null : <Text style={s.name} numberOfLines={1}>{`${name} ·`}</Text>}
      <Text style={s.time} numberOfLines={1} maxFontSizeMultiplier={1.1}>{time ?? "—"}</Text>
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
    time: { color: colors.text, fontSize: d.type.small + 1, fontWeight: "700", fontVariant: ["tabular-nums"] },
  });
