// Author: mertaygn, cglrgrkn
/**
 * SystemInfoPanel — Python'daki "Sistem Bilgileri" panelinin React karşılığı.
 * Yazılım sürümü, donanım sürümü, cihaz ID, uptime, toplam seans (UX-032: seans geçmişinin istatistiğinden).
 */
import { StyleSheet, Text, View } from "react-native";
import { useState, useEffect } from "react";
import { colors, spacing, typography, rs, radius } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { formatUptime } from "@/utils/uptime";
import { apiGet } from "@/services/apiClient";
import { useTranslation } from "react-i18next";

export function SystemInfoPanel() {
  const { t } = useTranslation();
  const { snapshot, connectionQuality, haveRealData } = useLiveData();
  const sysInfo = snapshot.system;
  const [uptime, setUptime] = useState("00:00:00");
  // ORTA fix: STM32 durumunu mount'ta BİR KEZ REST yerine CANLI snapshot.stm'den türet → seans sırasında
  // STM kablosu çıkar/koparsa panel bayat "Bağlı ✅" göstermesin. snapshot.stm WS ile sürekli güncellenir.
  // #69: bağlantı bayat/çevrimdışıyken (connectionQuality!='live') snapshot.stm de BAYAT olur → "Bağlı"
  // gösterme, "Bilinmiyor" de (yanlış-güvence yok).
  const stale = connectionQuality !== "live";
  const stmConnected = !stale && snapshot.stm === "online";
  // TD1: "bağlı" ile "uyumlu" AYRI — bağlı ama kartın yazılımı uyumsuzsa yeşil "Bağlı ✅" YALAN olurdu (tezgâh ölçtü).
  const stmUyumsuz = stmConnected && snapshot.stmUyum?.uyumlu === false;
  // İstem 110 R1 (tezgâh 09-12: "DDS v2.6 / uyum satırı nerede?"): kartın beyan ettiği sürüm + uyum durumu (saha desteği). Kart bağlı
  // değilse / bağlantı bayatsa / sürüm bilinmiyorsa "—" (yanlış güvence yok).
  const kartSurum = stmConnected ? snapshot.stmUyum?.surum || "" : "";
  const kartYazilimi = !kartSurum
    ? "—"
    : snapshot.stmUyum?.uyumlu === true
      ? t("ayarlar.sistemBilgi.kartYazilimiUyumlu", { surum: kartSurum })
      : snapshot.stmUyum?.uyumlu === false
        ? t("ayarlar.sistemBilgi.kartYazilimiUyumsuz", { surum: kartSurum })
        : t("ayarlar.sistemBilgi.kartYazilimiDogrulaniyor", { surum: kartSurum });

  // Çalışma süresi: WS snapshot'taki startTime'dan (process başlangıcı) her saniye hesaplanır.
  // (/api/system/info `uptime` DÖNDÜRMÜYOR → eski `d.uptime` hep undefined idi, panel "00:00:00"
  //  takılıydı. bkz. utils/uptime.ts + guii/REFACTOR_BUGS.md Faz F.)
  // YANLIŞ GÜVENCE: mockData'daki başlangıç snapshot'ında `system.startTime = new Date()` (modül
  // yükleme anı = UYGULAMANIN açılışı) var. Cihaza HİÇ bağlanılmamışken bile sayaç işliyor, panel
  // "Çalışma Süresi 00:03:21" diyordu — operatör cihazın ayakta olduğunu sanıyordu. Gerçek veri
  // gelmeden (haveRealData) ya da bağlantı yokken süre GÖSTERME.
  const uptimeKnown = haveRealData && !stale && !!sysInfo?.startTime;
  useEffect(() => {
    if (!uptimeKnown) { setUptime("—"); return; }
    const tick = () => setUptime(formatUptime(sysInfo?.startTime, Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sysInfo?.startTime, uptimeKnown]);

  // UX-032 (istem 134): "Toplam Seans 0 seans" yazıyordu, geçmişte 13 seans varken. `snapshot.system.totalSessions` HİÇ güncellenmiyor
  // (backend canlı durumu 0 ile kurar, artıran yok — ne saydığı belirsizdi) → değer seans geçmişinin istatistiğinden (profil başlığına göre
  // süzülü, Geçmiş ekranıyla aynı kaynak). GEÇ GELEN VERİ: okunana dek / okunamazsa "—" (uydurulmaz); bağlantı gelince ve seans bitince yeniden.
  const seansSurerken = snapshot.activeTreatment?.isActive === true;
  const [toplamSeans, setToplamSeans] = useState<number | null>(null);
  useEffect(() => {
    let gecerli = true;
    void apiGet<{ total_sessions?: unknown } | null>("/history/statistics", null, { silent: true }).then((s) => {
      if (gecerli) setToplamSeans(typeof s?.total_sessions === "number" ? s.total_sessions : null);
    });
    return () => {
      gecerli = false;
    };
  }, [stale, seansSurerken]);

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t("ayarlar.sistemBilgi.baslik")}</Text>

      <InfoRow label={t("ayarlar.sistemBilgi.yazilimSurumu")} value={`v${sysInfo?.softwareVersion ?? "1"}`} accent />
      <InfoRow label={t("ayarlar.sistemBilgi.cihazId")} value={sysInfo?.deviceId ?? "PEMF-001"} />
      <InfoRow label={t("ayarlar.sistemBilgi.calismaSuresi")} value={uptime} />
      <InfoRow
        label={t("ayarlar.sistemBilgi.toplamSeans")}
        value={toplamSeans === null ? "—" : t("ayarlar.sistemBilgi.seansSayisi", { count: toplamSeans })}
        valueTestID="sistem-toplam-seans"
      />
      <InfoRow
        label={t("ayarlar.sistemBilgi.stmBaglantisi")}
        value={
          stale ? t("ayarlar.sistemBilgi.stmBilinmiyor") : stmUyumsuz ? t("ayarlar.sistemBilgi.stmUyumsuz") : stmConnected ? t("ayarlar.sistemBilgi.stmBagli") : t("ayarlar.sistemBilgi.stmBekleniyor")
        }
        valueColor={stale ? "#94a3b8" : stmUyumsuz ? "#ef4444" : stmConnected ? "#22c55e" : "#f59e0b"}
      />
      <InfoRow label={t("ayarlar.sistemBilgi.kartYazilimi")} value={kartYazilimi} valueTestID="sistem-kart-yazilimi" />
    </View>
  );
}

function InfoRow({
  label, value, accent = false, valueColor, valueTestID,
}: {
  label: string; value: string; accent?: boolean; valueColor?: string; valueTestID?: string;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, accent && styles.rowValueAccent, valueColor ? { color: valueColor } : {}]} testID={valueTestID}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0a0f1e",
    borderRadius: 14,
    padding: spacing.md,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  title: { color: colors.text, fontWeight: "700", fontSize: typography.body, marginBottom: spacing.xs },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: rs(6),
    paddingHorizontal: spacing.sm,
    backgroundColor: "#0f172a",
    borderRadius: radius.md,
  },
  rowLabel: { flexShrink: 1, color: colors.textMuted, fontSize: typography.small },
  rowValue: { flexShrink: 0, color: colors.text, fontSize: typography.small, fontWeight: "700", textAlign: "right" },
  rowValueAccent: { color: colors.primary },
});
