// Author: mertaygn, cglrgrkn
/**
 * SystemInfoPanel — Python'daki "Sistem Bilgileri" panelinin React karşılığı.
 * Yazılım sürümü, donanım sürümü, cihaz ID, uptime, toplam seans (UX-032: seans geçmişinin istatistiğinden).
 */
import { StyleSheet, Text } from "react-native";
import { useState, useEffect } from "react";
import { List } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { formatUptime } from "@/utils/uptime";
import { apiGet } from "@/services/apiClient";
import { useTranslation } from "react-i18next";

/** Kartın beyan ettiği yazılım sürümü + uyum durumu (saha desteği; istem 110 R1). Kart bağlı değilse, bağlantı bayatsa ya da sürüm
 *  bilinmiyorsa "—": yanlış güvence yok. */
export function useBoardFirmwareText(): string {
  const { t } = useTranslation();
  const { snapshot, connectionQuality } = useLiveData();
  const surum = connectionQuality === "live" && snapshot.stm === "online" ? snapshot.stmUyum?.surum : "";
  if (!surum) return "—";
  if (snapshot.stmUyum?.uyumlu === true) return t("ayarlar.sistemBilgi.kartYazilimiUyumlu", { surum });
  if (snapshot.stmUyum?.uyumlu === false) return t("ayarlar.sistemBilgi.kartYazilimiUyumsuz", { surum });
  return t("ayarlar.sistemBilgi.kartYazilimiDogrulaniyor", { surum });
}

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
  const kartYazilimi = useBoardFirmwareText();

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

  const stm = stale
    ? t("ayarlar.sistemBilgi.stmBilinmiyor")
    : stmUyumsuz
      ? t("ayarlar.sistemBilgi.stmUyumsuz")
      : stmConnected
        ? t("ayarlar.sistemBilgi.stmBagli")
        : t("ayarlar.sistemBilgi.stmBekleniyor");
  return (
    <Panel title={t("ayarlar.sistemBilgi.baslik")} testID="sistem-bilgileri">
      <List>
        <ValueRow label={t("ayarlar.sistemBilgi.yazilimSurumu")} value={`v${sysInfo?.softwareVersion ?? "1"}`} />
        <ValueRow label={t("ayarlar.sistemBilgi.cihazId")} value={sysInfo?.deviceId ?? "PEMF-001"} />
        <ValueRow label={t("ayarlar.sistemBilgi.calismaSuresi")} value={uptime} />
        <ValueRow
          label={t("ayarlar.sistemBilgi.toplamSeans")}
          value={<Value testID="sistem-toplam-seans" text={toplamSeans === null ? "—" : t("ayarlar.sistemBilgi.seansSayisi", { count: toplamSeans })} />}
        />
        <ValueRow
          label={t("ayarlar.sistemBilgi.stmBaglantisi")}
          value={<Value text={stm} tone={stmUyumsuz ? "danger" : stale || !stmConnected ? "warn" : undefined} />}
        />
        <ValueRow label={t("ayarlar.sistemBilgi.kartYazilimi")} value={<Value testID="sistem-kart-yazilimi" text={kartYazilimi} />} />
      </List>
    </Panel>
  );
}

/** Sorun yokken değer düz yazıdır; renk yalnız dikkat isteyen durumda (tasarım s. 11). */
function Value({ text, tone, testID }: { text: string; tone?: "warn" | "danger"; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return <Text style={[s.value, tone && s[tone]]} testID={testID}>{text}</Text>;
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    value: { flexShrink: 1, marginLeft: "auto", textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    warn: { color: colors.warn },
    danger: { color: colors.dangerText },
  });
