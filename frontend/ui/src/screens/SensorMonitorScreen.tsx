// Author: mertaygn, cglrgrkn
/**
 * SensorMonitorScreen — Gerçek Zamanlı Sensör Grafikleri
 *
 * Python sensor_data_window.py'nin React karşılığı.
 *
 * SHP-11 (SAHİP ONAYLI Y551): gerçekte TEK sensör var (kabin sensörü MLX, kanal 6, Y306) → ana grafik kabin sensörünün TEK çizgisi;
 * bobin çipleri ve °C YALNIZ kabin dışında ölçen bobin / sıcaklık ölçen sensör varken (ESP); bobinler tek satırlık DURUM ŞERİDİNDE
 * ("Bobin N · çalışıyor · Hz · %"); bobin kartı yalnız ölçen ya da uyarısı (TD2 / TD5) olan bobinde. Başlık kabukta TEK
 * ("Cihaz Durumu"); ekranın kendi başlığı / açıklaması / "Anlık Değerler" kalktı. ZG-1 zaman penceresi + sürükleme KALIR.
 * Ölçüm kanıtı backend'in `measuredFields`i (Y6 / D1.67) — bobin numarasından TAHMİN EDİLMEZ.
 */
import { useState, useCallback, useMemo, memo } from "react";
import {
  Text,
  View,
  StyleSheet,
  TouchableOpacity,
} from "react-native";
import { saatMetni, type ZamanPenceresi } from "@/components/visual/chartLayout";
import { colors, spacing, typography, rf, rs, layoutMax } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { gorunurBobinler, STM_BOBIN_SAYISI, tumSlotIdleri } from "@/services/bobinGorunurlugu";
import { Chip } from "@/components/ui/Chip";
import { dokunmatikMi } from "@/utils/dokunmatik";
import { akimOlcumuYokMetni, alanDogrulanamadiMetni, akimOlcumuAcik } from "@/utils/olculenAlan";
import { useResponsive } from "@/hooks/useResponsive";
import { useTranslation } from "react-i18next";
import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { bobinOlcumAlanlari, KABIN_SENSORU_KANALI, kabinSensoruKanaliMi } from "@/utils/kabinSensoru";

// Grafikteki çizgi renkleriyle BİREBİR aynı kategorik palet (legend/filtre butonu + stat kartı tutarlılığı).
const COIL_COLORS = [
  "#EF4444", "#3B82F6", "#22C55E", "#F97316",
  "#A855F7", "#06B6D4", "#EC4899", "#EAB308",
];

export function SensorMonitorScreen() {
  const { t } = useTranslation();
  // [S5 adım 11 / ekranB-3] Grafik yüksekliği pencereye bağlı: sabit rs(280) yatay telefonda
  // (yükseklik 360-430) ekranın neredeyse tamamını yiyor, kart ızgarası görünmüyordu.
  // Taban rs(160): RealtimeChart PAD sabitleriyle çizim alanı ~100 px'in altına düşmesin.
  const { height: pencereY } = useResponsive();
  const grafikY = Math.max(rs(160), Math.min(rs(280), Math.round(pencereY * 0.45)));
  // YÜKSEK fix: ham wsConnected yerine connectionQuality (live/stale/offline). WS soketi açık ama backend
  // sensör yayınını durdurduysa (STM/köprü/MQTT donması) "CANLI" göstermek operatörü DONMUŞ veriyi canlı
  // sanmaya iter (medikal yanıltma). connectionQuality 'stale' bunu "GECİKMELİ" olarak ayırt eder.
  const { snapshot, sensorHistory, connectionQuality, telemetryStale } = useLiveData();
  // Grafik genişliği, sarmalayıcının GERÇEK genişliğinden (onLayout) ölçülür → her telefon/
  // yön için container'a tam oturur; tablet/geniş ekranda 1200'de sınırlanır.
  const [chartW, setChartW] = useState(0);
  // ZG-1 (sahip 13-11): zaman penceresi — tümü / son N (canlıyı izler) / sabit (web'de grafikte sürükleyerek).
  const [pencere, setPencere] = useState<ZamanPenceresi>({ tip: "tumu" });
  const sonMu = (sn: number) => pencere.tip === "son" && pencere.sn === sn;
  const coils = snapshot.coils ?? [];
  // CH4 · Y154: akım sensörü KAPALIYKEN (varsayılan) "Akım" satırı hiç çizilmez.
  const akimOlcumu = akimOlcumuAcik(snapshot);
  /**
   * ÇİZİLECEK BOBİNLER — Kontrol sekmesiyle AYNI kural (tek kaynak).
   *
   * ⚠️ Bu ekran `Array.from({length: 8})` ile KOŞULSUZ 8 bobin çiziyordu: cihazı olmayan
   * slot 8 dahil, hepsi "Bağlı değil" ya da kısa çizgi dolu kartlar. Sahip tek bir gezici
   * manyetik sonda kullanıyor; ekranın çoğu boş kutuyla doluyordu ve gerçek ölçüm o
   * kalabalığın içinde kayboluyordu.
   */
  const cizilecek = gorunurBobinler<{ id: number; connected?: boolean; running?: boolean }>(
    coils.length > 0 ? coils : Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => ({ id: i + 1 })),
  ).map((c) => c.id);

  // Seçim varsayılanı TÜM slotlar (slot 8 ortaya çıkınca — ESP bağlı / çalışıyor — çipi seçili gelsin).
  const [visibleCoils, setVisibleCoils] = useState<Set<number>>(new Set(tumSlotIdleri()));
  // ⚠️ İG-6.92: grafiğe YALNIZ çipi çizilen (görünür) VE seçili bobinler girer. Süzülmemiş küme gizli slot 8'in serisini de
  // çiziyordu (ESP kapalı simde slot 8 `sensor_data` yayınlar; çipi olmadığı için kapatılamaz, ≈0 mT'si mT eksenini 0'a çeker).
  // Çalışan slot 8 `gorunurBobinler` gereği görünür kalır → eğrisi de çizilir. Kapı: sensorGrafigiGizliSlot.IG692.test.tsx
  // SHP-11 (c): grafik adayları = kabin sensörü + kabin DIŞINDA alan / sıcaklık ÖLÇEN görünür bobinler (ESP). Ölçmeyen bobinin serisi
  // (sim döngüsünün uydurma mT'si dahil) grafiğe girmez → İG-6.92'nin gizli slot 8'i de, boş 7 eğri kalabalığı da yok.
  const olcuyor = (c: { measuredFields?: string[] } | undefined, alan: string) =>
    Array.isArray(c?.measuredFields) && c.measuredFields.includes(alan);
  const ekOlcenler = cizilecek.filter((id) => {
    const c = coils.find((x) => x.id === id);
    return !kabinSensoruKanaliMi(id) && (olcuyor(c, "magneticMt") || olcuyor(c, "objectTemp"));
  });
  // SHP-11 (b) · Y6: °C yalnız bir kanal sıcaklık ÖLÇÜYORSA çizilir (ölçülmeyen 0,0 °C kesikli çizgi + −1…1 °C ekseni yoktu).
  const sicaklikOlculuyor = coils.some((c) => olcuyor(c, "objectTemp"));
  const grafikAnahtar = [KABIN_SENSORU_KANALI, ...ekOlcenler].join(",");
  // INC-D-11: çip satırı YALNIZ kabin dışında ölçen bobin varken çizilir — tek aday (kabin) kaldığında seçim gizli satırda takılı kalmasın
  // (kapatılmış kabin çipi + satır kalktı = boş grafik, geri açacak düğme yok): tek aday HER ZAMAN çizilir.
  const grafikBobinleri = useMemo(() => {
    const adaylar = grafikAnahtar.split(",").map(Number);
    return new Set(adaylar.length === 1 ? adaylar : adaylar.filter((id) => visibleCoils.has(id)));
  }, [grafikAnahtar, visibleCoils]);
  const [showMagnetic, setShowMagnetic] = useState(true);
  const [showTemp, setShowTemp] = useState(true);
  // INC-D-11: eksen satırı yalnız sıcaklık ÖLÇÜLÜYORKEN çizilir — satır gizliyken mT kapalı kalamaz (boş grafik); seçim satır dönünce geçerli.
  const mtEtkin = showMagnetic || !sicaklikOlculuyor;

  const toggleCoil = useCallback((id: number) => {
    setVisibleCoils((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  }, []);

  return (
    <View style={styles.container}>
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
      {/* SHP-11 (d): başlık kabukta TEK ("Cihaz Durumu") — burada yalnız bağlantı rozeti. */}
      <View style={styles.header}>
        <View style={[styles.wsBadge, telemetryStale && styles.wsBadgeStale, connectionQuality === "offline" && styles.wsBadgeOff]}>
          <View style={[styles.wsDot, telemetryStale && styles.wsDotStale, connectionQuality === "offline" && styles.wsDotOff]} />
          <Text style={[styles.wsText, telemetryStale && { color: "#f59e0b" }, connectionQuality === "offline" && { color: "#ef4444" }]}>
            {connectionQuality === "offline" ? t("sensor.baglantiYok") : telemetryStale ? t("sensor.gecikmeli") : t("sensor.rozetCanli")}
          </Text>
        </View>
      </View>

      {/* Chart controls — SHP-11 (b): tek eksen (mT) varken eksen seçimi anlamsız → yalnız sıcaklık ölçülüyorsa. */}
      {sicaklikOlculuyor ? (
      <View style={styles.controlRow}>
        <Text style={styles.controlLabel}>{t("sensor.eksen")}</Text>
        <TouchableOpacity
          style={[styles.axisChip, showMagnetic && styles.axisChipMag]}
          onPress={() => setShowMagnetic((v) => !v)}
        >
          <Text style={styles.axisChipText}>{t("sensor.manyetik")}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.axisChip, showTemp && styles.axisChipTemp]}
          onPress={() => setShowTemp((v) => !v)}
        >
          <Text style={styles.axisChipText}>{t("sensor.sicaklik")}</Text>
        </TouchableOpacity>
      </View>
      ) : null}

      {/* ZG-1: zaman penceresi (yakınlaştırma) */}
      <View style={styles.controlRow}>
        <Text style={styles.controlLabel}>{t("sensor.zaman.etiket")}</Text>
        <Chip testID="zaman-tumu" label={t("sensor.zaman.tumu")} active={pencere.tip === "tumu"} onPress={() => setPencere({ tip: "tumu" })} />
        <Chip testID="zaman-600" label={t("sensor.zaman.son10dk")} active={sonMu(600)} onPress={() => setPencere({ tip: "son", sn: 600 })} />
        <Chip testID="zaman-120" label={t("sensor.zaman.son2dk")} active={sonMu(120)} onPress={() => setPencere({ tip: "son", sn: 120 })} />
        <Chip testID="zaman-30" label={t("sensor.zaman.son30sn")} active={sonMu(30)} onPress={() => setPencere({ tip: "son", sn: 30 })} />
        {pencere.tip === "sabit" ? (
          <>
            <Text testID="zaman-secili" style={styles.controlLabel}>
              {t("sensor.zaman.secili", { bas: saatMetni(pencere.bas), son: saatMetni(pencere.son) })}
            </Text>
            <Chip testID="zaman-canli" label={t("sensor.zaman.canliyaDon")} active onPress={() => setPencere({ tip: "tumu" })} />
          </>
        ) : null}
      </View>
      {!dokunmatikMi() ? <Text style={styles.zamanIpucu}>{t("sensor.zaman.ipucu")}</Text> : null}

      {/* Coil filter buttons — SHP-11 (c): YALNIZ kabin dışında ölçen bobin varken (kabin + o bobinler). */}
      {ekOlcenler.length > 0 ? (
      <View style={styles.coilBtnRow}>
        {[KABIN_SENSORU_KANALI, ...ekOlcenler].map((id) => {
          const coil = coils.find((c) => c.id === id);
          const connected = coil?.connected ?? false;
          const active = visibleCoils.has(id);
          const color = COIL_COLORS[id - 1];
          return (
            // [S3 adım 5] Ortak çip: eski gövde paddingVertical 6 ile 320 px'te 28 px yükseklikteydi
            // ve 8 düğme 4 px aralıkla diziliyordu → komşu bobin filtresine basılıyordu.
            <Chip
              key={id}
              label={kabinSensoruKanaliMi(id) ? t("kontrol.kabinSensoru.baslik") : t("kontrol.bobin.baslik", { id })}
              active={active}
              onPress={() => toggleCoil(id)}
              // INC-D-10 (Y306): kabin sensörü çipi ekran okuyucuda da "Kabin sensörü" — "Bobin 6" DEĞİL
              accessibilityLabel={kabinSensoruKanaliMi(id) ? t("sensor.kabinGrafikGosterGizle") : t("sensor.grafikGosterGizle", { id })}
              style={[styles.coilBtn, !connected && styles.coilBtnOffline]}
              activeStyle={{ backgroundColor: color + "33", borderColor: color }}
              textStyle={styles.coilBtnText}
              activeTextStyle={{ color }}
              left={<View style={[styles.coilBtnDot, { backgroundColor: active ? color : "#475569" }]} />}
            />
          );
        })}
      </View>
      ) : null}

      {/* Main chart */}
      <View style={styles.chartArea} onLayout={(e) => setChartW(e.nativeEvent.layout.width)}>
        {chartW > 0 && (
          <RealtimeChart
            history={sensorHistory}
            visibleCoils={grafikBobinleri}
            showMagnetic={mtEtkin}
            showTemp={showTemp && sicaklikOlculuyor}
            // [S7 adım 2] 1200 px kapağı kaldırıldı: eksen boşlukları artık genişlikten
            // türetiliyor, geniş ekranda grafik kabı tam kullanır.
            width={chartW}
            height={grafikY}
            pencere={pencere}
            // Sürüş varken nokta zaten yolda → "bobinler çalışınca" denmez.
            emptyHint={coils.some((c) => c.running) ? undefined : t("kabuk.grafik.bosIpucu")}
            onAralikSec={(bas, son) => setPencere({ tip: "sabit", bas, son })}
          />
        )}
      </View>

      {/* Y306 (madde 6): MLX alanı AYRI kabin sensörü kartında (bobin kartında değil). */}
      <KabinSensoruKarti />
      {/* SHP-11 (c): bobinler TEK satırlık durum şeridinde (çalışıyor · Hz · % / hazır / bağlı değil). */}
      <View style={styles.serit} testID="sensor-bobin-serit" accessibilityLabel={t("sensor.serit.etiket")}>
        {cizilecek.map((id) => {
          const coil = coils.find((c) => c.id === id);
          // ⚠️ ÇALIŞAN (enerjili) bobin bağlantısı düşse de "çalışıyor" der — "bağlı değil" diye boşta sanılmaz (İG-6.92 KARŞIT).
          const durum = coil?.running
            ? [
                t("sensor.serit.calisiyor"),
                ...(coil.frequencyHz > 0 ? [`${coil.frequencyHz} Hz`] : []),
                ...(coil.dutyCycle > 0 ? [t("ai.ortak.yuzde", { deger: coil.dutyCycle })] : []),
              ].join(" · ")
            : coil?.connected
              ? t("sensor.serit.hazir")
              : t("sensor.serit.bagliDegil");
          return (
            <View key={id} style={styles.seritOge}>
              <View style={[styles.statDot, { backgroundColor: coil?.running ? "#22c55e" : coil?.connected ? COIL_COLORS[id - 1] : "#334155" }]} />
              <Text style={styles.seritMetin} testID={`sensor-serit-${id}`}>{`${t("kontrol.bobin.baslik", { id })} · ${durum}`}</Text>
            </View>
          );
        })}
      </View>
      {/* Bobin kartı YALNIZ ölçen (kabin alanı hariç) ya da TD2 / TD5 uyarısı olan bobinde — boş "Bağlı değil" / "—" kartı yok. */}
      <ResponsiveGrid minItemWidth={160}>
        {cizilecek.filter((id) => {
          const coil = coils.find((c) => c.id === id);
          const alanlar = (bobinOlcumAlanlari(id, coil?.measuredFields) ?? []).filter((f) => f !== "currentA" || akimOlcumu);
          return alanlar.length > 0 || (!kabinSensoruKanaliMi(id) && coil?.alanDogrulanamadi === true) || (akimOlcumu && coil?.akimGuvenilmez === true);
        }).map((id) => {
          const coil = coils.find((c) => c.id === id);
          const pts = sensorHistory[id] ?? [];
          const latest = pts[pts.length - 1];
          const color = COIL_COLORS[id - 1];
          return (
            <CoilStatCard
              key={id}
              id={id}
              color={color}
              connected={coil?.connected ?? false}
              running={coil?.running ?? false}
              magneticMt={latest?.magneticMt ?? coil?.magneticMt ?? 0}
              objectTemp={latest?.objectTemp ?? coil?.objectTemp ?? 0}
              currentA={latest?.currentA ?? coil?.currentA ?? 0}
              frequencyHz={coil?.frequencyHz ?? 0}
              measuredFields={bobinOlcumAlanlari(id, coil?.measuredFields)}
              alanDogrulanamadi={!kabinSensoruKanaliMi(id) && coil?.alanDogrulanamadi === true}
              akimGuvenilmez={coil?.akimGuvenilmez === true}
              akimOlcumu={akimOlcumu}
            />
          );
        })}
      </ResponsiveGrid>
    </View>
  );
}

// F-3: memo → yalnız kendi bobininin değeri değişince render (WS her tick'te 8 kartı yeniden
// reconcile etmesin). Tüm prop'lar primitive → shallow-compare kesin.
const CoilStatCard = memo(function CoilStatCard({
  id, color, connected, running,
  magneticMt, objectTemp, currentA, frequencyHz, measuredFields, alanDogrulanamadi = false, akimGuvenilmez = false,
  akimOlcumu = false,
}: {
  id: number; color: string; connected: boolean; running: boolean;
  magneticMt: number; objectTemp: number; currentA: number; frequencyHz: number;
  measuredFields?: string[];
  /** TD2: alan sensörü ayarı doğrulanamadı → değer gösterilmez, neden yazılır. */
  alanDogrulanamadi?: boolean;
  /** TD5: akım ölçümü güvenilmez → değer gösterilmez, "Akım ölçümü yok". */
  akimGuvenilmez?: boolean;
  /** CH4 · Y154: akım sensörü açık mı (backend bayrağı). Kapalıyken "Akım" satırı ve TD5 metni ÇİZİLMEZ. */
  akimOlcumu?: boolean;
}) {
  const { t } = useTranslation();
  // ⚠️ ÖLÇÜLMEYEN ALAN KISA ÇİZGİ (—), SIFIR DEĞİL. Bobin 1-5'te yalnız ACS712 (akım),
  // bobin 6-7'de yalnız MLX (sıcaklık/alan) var. `0.00 mT` / `0.0 °C` yazmak "ölçtüm,
  // sıfır çıktı" diye okunur → operatör var olmayan bir sensöre güvenir. Kaynak backend'in
  // GELEN telemetriden türettiği `measuredFields`; bobin numarasından TAHMİN edilmez.
  // ⚠️ memo shallow-compare: `measuredFields` bir DİZİ, ama backend onu yalnız ölçüm
  // kümesi DEĞİŞİNCE yeniden üretir (`sorted(set)`), her tick'te değil — yine de referans
  // değişebilir; en kötü hâl gereksiz bir render, yanlış değer değil.
  const olcum = (alan: string) =>
    !(alan === "magneticMt" && alanDogrulanamadi) &&
    !(alan === "currentA" && akimGuvenilmez) &&
    Array.isArray(measuredFields) &&
    measuredFields.includes(alan);
  return (
    <View style={[styles.statCard, { borderColor: connected ? color + "44" : "#1e293b" }]}>
      <View style={styles.statCardHeader}>
        <View style={[styles.statDot, { backgroundColor: running ? "#22c55e" : connected ? color : "#334155" }]} />
        <Text style={styles.statCardTitle}>{t("kontrol.bobin.baslik", { id })}</Text>
        {/* ⚠️ GEZİCİ SONDA ROZETİ (sahip kurulumu 2026-09-11: "1 tane sensör kullanıp
            onu kutu içerisinde gezdirmeyi planlıyorum").
            Manyetik değer, firmware'in o sensörü BAĞLADIĞI bobin numarasıyla geliyor
            (`PEMF_SENSOR_BOBIN_IDLERI` → bugün bobin 6). Ama sonda kabinde GEZİYOR:
            "Bobin 6: 1,84 mT" satırı "bobin 6 bu alanı üretiyor" diye okunur — oysa
            değer, sondanın O AN durduğu noktadaki TOPLAM alandır (tüm bobinlerin katkısı
            + dünya alanı). Rozet bu yanlış okumayı keser.
            ⚠️ Bobin numarasından TAHMİN EDİLMEZ: hangi bobinin `magneticMt` ölçtüğü
            `measuredFields`ten gelir → sensör başka bir kanala taşınırsa rozet onu izler. */}
        {olcum("magneticMt") && <Text style={styles.sondaRozet}>{t("sensor.geziciSonda")}</Text>}
      </View>
      {connected ? (
        <>
          <Metric
            label={olcum("magneticMt") ? t("sensor.alanSonda") : t("sensor.manyetikEtiket")}
            value={olcum("magneticMt") ? `${magneticMt.toFixed(2)} mT` : "—"}
            color="#22c55e"
          />
          {alanDogrulanamadi ? <Text style={styles.offlineText}>{alanDogrulanamadiMetni()}</Text> : null}
          {akimOlcumu && akimGuvenilmez ? <Text style={styles.offlineText}>{akimOlcumuYokMetni()}</Text> : null}
          <Metric
            label={t("kontrol.bobin.sicaklik")}
            value={olcum("objectTemp") ? `${objectTemp.toFixed(1)} °C` : "—"}
            color={olcum("objectTemp") && objectTemp > 45 ? "#ef4444" : "#fb923c"}
          />
          {akimOlcumu ? (
            <Metric
              label={t("sensor.akim")}
              value={olcum("currentA") ? `${currentA.toFixed(3)} A` : "—"}
              color="#60a5fa"
            />
          ) : null}
          <Metric label={t("kontrol.bobin.frekans")} value={frequencyHz > 0 ? `${frequencyHz} Hz` : "—"} color="#a78bfa" />
        </>
      ) : (
        <Text style={styles.offlineText}>{t("sensor.bagliDegil")}</Text>
      )}
    </View>
  );
});

function Metric({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // UX-075 (Y562): en küçük yazı 12 px — sabit 9 / rf(11) / rf(12) (320 px telefonda 9–11) yerine taban belirteçler.
  sondaRozet: { color: "#22c55e", fontSize: typography.small, fontWeight: "700", marginLeft: "auto" },
  // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı rs(160)+güvenli alan (mobil) /
  // rs(84) (masaüstü) veriyor. Ekranın kendi paddingBottom'ı bunun ÜSTÜNE binip sayfa sonunda
  // ~200 px ölü alan bırakıyordu.
  container: { padding: spacing.md, gap: spacing.md, width: "100%", maxWidth: layoutMax.genis, alignSelf: "center" },
  chartArea: { width: "100%", alignItems: "center" },
  header: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  wsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#052e16",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#16a34a",
  },
  wsBadgeStale: { backgroundColor: "#1c1917", borderColor: "#78350f" }, // amber — WS açık ama telemetri donuk
  wsBadgeOff: { backgroundColor: "#1f1315", borderColor: "#7f1d1d" },   // red — gerçek bağlantı yok
  wsDot: { width: rs(8), height: rs(8), borderRadius: 4, backgroundColor: "#22c55e" },
  wsDotStale: { backgroundColor: "#f59e0b" },
  wsDotOff: { backgroundColor: "#ef4444" },
  wsText: { color: "#22c55e", fontWeight: "700", fontSize: typography.small },

  controlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  controlLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600" },
  zamanIpucu: { color: colors.textSubtle, fontSize: typography.small, marginTop: -spacing.xs, marginBottom: spacing.xs },
  axisChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 20,
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#334155",
  },
  axisChipMag: { borderColor: "#22c55e", backgroundColor: "#052e16" },
  axisChipTemp: { borderColor: "#fb923c", backgroundColor: "#431407" },
  axisChipText: { color: colors.text, fontSize: typography.small, fontWeight: "600" },

  // [S3 adım 5] Boşluk 4 → 8: komşu çipe basma riski (hitSlop ≤ gap/2 kuralının ön koşulu).
  coilBtnRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  // Yükseklik/padding artık Chip ilkelinden; burada yalnız RENK ve çerçeve kalır.
  coilBtn: {
    borderRadius: 8,
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#334155",
  },
  coilBtnOffline: { opacity: 0.4 },
  coilBtnDot: { width: rs(6), height: rs(6), borderRadius: 3 },
  coilBtnText: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "600" },

  // SHP-11 (c): bobin durum şeridi — sarmalı tek satır (dar ekranda alta iner).
  serit: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  seritOge: { flexDirection: "row", alignItems: "center", gap: rs(6) },
  seritMetin: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600" },
  // [S1 adım 6] statsGrid kaldırıldı: sütun kararı artık ResponsiveGrid'de, GERÇEK kap
  // genişliğinden veriliyor. Eski flexWrap+flex:1 son satırdaki kartları da geriyordu
  // (3 sütunda son 2 kart komşularından geniş çıkıyordu).
  statCard: {
    backgroundColor: "#0a0f1e",
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.xs,
  },
  statCardHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  statDot: { width: rs(8), height: rs(8), borderRadius: 4 },
  statCardTitle: { color: colors.text, fontWeight: "700", fontSize: typography.small },
  metric: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  metricLabel: { color: colors.textMuted, fontSize: typography.small },
  metricValue: { fontWeight: "700", fontSize: typography.caption, fontVariant: ["tabular-nums"] as any },
  offlineText: { color: "#475569", fontSize: typography.small, textAlign: "center", paddingVertical: spacing.sm },
});
