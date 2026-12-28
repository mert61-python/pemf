// Author: mertaygn, cglrgrkn
/**
 * BG16 — profil seçme ekranında süren seans: sayfa yenilenince profil yeniden sorulur (profil bilerek hatırlanmaz), ama seans sürmektedir.
 * Şerit hastayı ve kalan süreyi yazar; durdurma aynı ekrandaki yüzen ACİL DURDUR'dadır. Kaynak GERÇEK canlı durum (tanıtımın örneği değil).
 * Canlı veri eskiyse / kart bağlı değilse "sürüyor" denmez ve süre yazılmaz (Seans ekranındaki satırla aynı kural).
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useLiveData } from "@/context/LiveDataContext";
import { gecenSn } from "@/services/twinBridge";
import { colors, layoutMax, radius, spacing, typography } from "@/theme/tokens";
import { adVeSahip } from "@/utils/patientIdentity";
import { sessionUnverified } from "@/utils/sessionFreshness";

const TICK_MS = 5000;

export function RunningSessionStrip() {
  const { t } = useTranslation();
  const { snapshot, gercekSnapshot, wsConnected, telemetryStale, haveRealData } = useLiveData();
  const live = gercekSnapshot ?? snapshot;
  const session = live.activeTreatment;
  const running = session?.isActive === true;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => tick((n) => n + 1), TICK_MS);
    return () => clearInterval(id);
  }, [running]);
  if (!running) return null;

  const stale = telemetryStale || !wsConnected || sessionUnverified(live, haveRealData);
  // Bağlantı yokken ad da eskidir (o arada başka hayvanın seansı başlamış olabilir) → yazılmaz.
  const name = wsConnected ? adVeSahip(live.patient?.name ?? "", live.patient?.owner, null) : "";
  const title = stale
    ? (name ? t("kontrol.ekran.seansSuruyorBayat", { ad: name }) : t("kontrol.ekran.seansSuruyorBayatAdsiz"))
    : (name ? t("kontrol.ekran.seansSuruyor", { ad: name }) : t("kontrol.ekran.seansSuruyorAdsiz"));
  const elapsed = stale || !(session.durationSec > 0) ? null : gecenSn(session, Date.now() / 1000);
  const remaining = elapsed === null ? "" : `${t("giris.hosGeldin.seansKalan", { dk: Math.ceil((session.durationSec - elapsed) / 60) })} · `;
  return (
    <View style={[styles.strip, stale && styles.stale]} testID="karsilama-seans-suruyor">
      <Text style={styles.title} accessibilityRole="alert">{title}</Text>
      <Text style={styles.detail}>{`${remaining}${t("giris.hosGeldin.seansaDon")}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    width: "100%", maxWidth: layoutMax.icerik, gap: spacing.xs, padding: spacing.md, marginBottom: spacing.lg,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.success, backgroundColor: "#052e1a",
  },
  stale: { borderColor: colors.warning, backgroundColor: "#2a1f05" },
  title: { color: colors.text, fontSize: typography.body, fontWeight: "700" },
  detail: { color: colors.textMuted, fontSize: typography.small },
});
