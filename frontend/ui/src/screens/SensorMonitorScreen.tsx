// Author: mertaygn, cglrgrkn
/**
 * Sensörler — canlı ölçüm (tasarım s. 61, 108, 148). Solda büyüklük başına bir grafik, sağda bobinler tablosu ve kabin sensörü.
 *
 * SHP-11 (SAHİP ONAYLI Y551): gerçekte TEK sensör var (kabin sensörü MLX, kanal 6, Y306) → alan grafiği onun tek çizgisidir. Sıcaklık grafiği,
 * bobin çipleri ve tablonun sıcaklık sütunu YALNIZ kabin dışında ölçen bobin / sıcaklık ölçen sensör varken çizilir. Ölçüm kanıtı backend'in
 * `measuredFields`i (Y6 / D1.67), bobin numarasından TAHMİN EDİLMEZ; ölçülmeyen "—", 0 uydurulmaz. ZG-1 zaman penceresi + sürükleme KALIR.
 */
import { type ComponentProps, type ReactNode, useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Polyline } from "react-native-svg";
import { Radio, Unplug } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { CabinSensorCard } from "@/components/domain/CabinSensorCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { List } from "@/components/ui/ListRow";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { saatMetni, type ZamanPenceresi } from "@/components/visual/chartLayout";
import { type ChartField, drawsLive } from "@/components/visual/chartModel";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { ondalikMetni } from "@/i18n/lang";
import { gorunurBobinler, STM_BOBIN_SAYISI, tumSlotIdleri } from "@/services/coilVisibility";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import type { CoilStatus, SensorDataPoint } from "@/types/domain";
import { cihazYok } from "@/utils/homeView";
import { measureText } from "@/utils/measureText";
import { dokunmatikMi } from "@/utils/touchDevice";
import { KABIN_SENSORU_KANALI, kabinSensoruKanaliMi } from "@/utils/cabinSensor";
import { akimOlcumuAcik, akimOlcumuYokMetni, alanDogrulanamadiMetni, alanGosterilebilir } from "@/utils/fieldRead";

/** Bobin bilgisi hiç gelmediyse yalnız numara bilinir. */
type Coil = Partial<CoilStatus> & { id: number };

const measures = (c: Coil | undefined, field: string) => Array.isArray(c?.measuredFields) && c.measuredFields.includes(field);
/** Bobinin KENDİ alan ölçümü: kanal 6'nın alanı kabin sensörünündür (Y306). */
const measuresOwnField = (c: Coil) => !kabinSensoruKanaliMi(c.id) && measures(c, "magneticMt");

/** Bu sıcaklığın üstü kırmızı yazılır. */
const HOT = 45;
/** Tablodaki küçük çizginin nokta sayısı. */
const TREND_POINTS = 40;

export function SensorMonitorScreen() {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { snapshot, sensorHistory, connectionQuality, telemetryStale, haveRealData } = useLiveData();
  // 2.4.5 #35: kart takılı değilken çizilen, kartın son ölçümleridir (karar her çizimde canlı durumdan — kart takılınca «CANLI» döner).
  const noBoard = cihazYok({ wsConnected: true, donanim: snapshot.stm, kart: snapshot.stm, veriGeldi: haveRealData });
  // ZG-1 (sahip 13-11): zaman penceresi — tümü / son N (canlıyı izler) / sabit (web'de grafikte sürükleyerek).
  const [pencere, setPencere] = useState<ZamanPenceresi>({ tip: "tumu" });
  // Seçim varsayılanı TÜM slotlar: slot 8 ortaya çıkınca (ESP bağlı / çalışıyor) çipi seçili gelsin.
  const [selected, setSelected] = useState<Set<number>>(new Set(tumSlotIdleri()));

  // CH4 · Y154: akım sensörü KAPALIYKEN (varsayılan) akım hiç yazılmaz.
  const showCurrent = akimOlcumuAcik(snapshot);
  // Görünür bobinler — Seans ekranıyla AYNI kural (tek kaynak). İG-6.92: gizli slot 8 grafiğe de tabloya da girmez.
  const coils = gorunurBobinler<Coil>(snapshot.coils?.length ? snapshot.coils : Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => ({ id: i + 1 })));
  const extraSources = coils.filter((c) => !kabinSensoruKanaliMi(c.id) && (measures(c, "magneticMt") || measures(c, "objectTemp"))).map((c) => c.id);
  const showTemperature = coils.some((c) => measures(c, "objectTemp"));

  const sources = [KABIN_SENSORU_KANALI, ...extraSources];
  // INC-D-11: çip satırı kalkınca (kabin dışı ölçen kalmadı) kapatılmış seçim gizlide kalmasın: tek kaynak HER ZAMAN çizilir.
  const shown = sources.length === 1 ? sources : sources.filter((id) => selected.has(id));
  const fieldKey = shown.filter((id) => kabinSensoruKanaliMi(id) || measures(coils.find((c) => c.id === id), "magneticMt")).join();
  const temperatureKey = shown.filter((id) => measures(coils.find((c) => c.id === id), "objectTemp")).join();
  const toggle = (id: number) => {
    if (shown.length === 1 && shown[0] === id) return; // son çizgi kapatılmaz: ekran boş kalırdı
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  };

  // Grafik bir ölçüm gelene dek boştur; cihaz hiç bağlı değilse boş eksen yerine ne yapılacağı yazar. Bağlantı sonradan gelince grafik çizilir.
  const noDevice = !coils.some((c) => c.connected || c.running) && !sources.some((id) => sensorHistory[id]?.length);
  // «Canlı» yalnız rozetin durduğu grafik o anki ölçümü çizerken: veri beklenirken ve geçmişten aralık seçiliyken yazmaz (GK6 YENİ-A11).
  const badge = (field: ChartField, key: string) => connectionQuality === "offline"
    ? <Badge tone="danger" icon={<Unplug />} label={t("sensor.baglantiYok")} />
    : noBoard
      ? <Badge tone="warn" icon={<Unplug />} label={t("kabuk.baglanti.cihazYok")} />
      : telemetryStale
        ? <Badge tone="warn" icon={<Radio />} label={t("sensor.gecikmeli")} />
        : drawsLive({ history: sensorHistory, coils: key.split(",").map(Number), field, pencere })
          ? <Badge tone="good" icon={<Radio />} label={t("sensor.rozetCanli")} />
          : null;
  // Sürüş varken nokta zaten yolda → "bobinler çalışınca" denmez.
  const emptyHint = coils.some((c) => c.running) ? undefined : t("kabuk.grafik.bosIpucu");
  const chart = (field: ChartField, key: string, title: string, withBadge: boolean, alone: boolean) => (
    <ChartPanel
      field={field}
      coilKey={key}
      title={title}
      badge={withBadge ? badge(field, key) : null}
      alone={alone}
      history={sensorHistory}
      pencere={pencere}
      onAralikSec={(bas, son) => setPencere({ tip: "sabit", bas, son })}
      emptyHint={emptyHint}
    />
  );
  const fieldTitle = extraSources.some((id) => measures(coils.find((c) => c.id === id), "magneticMt")) ? t("sensor.manyetik") : t("sensor.manyetikKabin");

  // Anahtar: son kaç saniye; "tumu" hepsi. Grafikten aralık seçiliyken hiçbiri seçili görünmez.
  const windows = [
    { key: "tumu", label: t("sensor.zaman.tumu"), testID: "zaman-tumu" },
    { key: "600", label: t("sensor.zaman.son10dk"), testID: "zaman-600" },
    { key: "120", label: t("sensor.zaman.son2dk"), testID: "zaman-120" },
    { key: "30", label: t("sensor.zaman.son30sn"), testID: "zaman-30" },
  ];

  return (
    <View style={s.screen}>
      <View style={s.bar}>
        <Tabs
          items={windows}
          value={pencere.tip === "son" ? String(pencere.sn) : pencere.tip}
          onChange={(key) => setPencere(key === "tumu" ? { tip: "tumu" } : { tip: "son", sn: Number(key) })}
        />
        {pencere.tip === "sabit" ? (
          <>
            <Text testID="zaman-secili" style={s.selected}>{t("sensor.zaman.secili", { bas: saatMetni(pencere.bas), son: saatMetni(pencere.son) })}</Text>
            <Button variant="secondary" testID="zaman-canli" label={t("sensor.zaman.canliyaDon")} onPress={() => setPencere({ tip: "tumu" })} />
          </>
        ) : dokunmatikMi() ? null : <Text style={s.hint}>{t("sensor.zaman.ipucu")}</Text>}
      </View>
      {extraSources.length > 0 ? (
        <ChipRow>
          {sources.map((id) => (
            <Chip
              key={id}
              label={kabinSensoruKanaliMi(id) ? t("kontrol.kabinSensoru.baslik") : t("kontrol.bobin.baslik", { id })}
              active={shown.includes(id)}
              onPress={() => toggle(id)}
              // INC-D-10 (Y306): kabin sensörü ekran okuyucuda da "Kabin sensörü", "Bobin 6" DEĞİL.
              accessibilityLabel={kabinSensoruKanaliMi(id) ? t("sensor.kabinGrafikGosterGizle") : t("sensor.grafikGosterGizle", { id })}
            />
          ))}
        </ChipRow>
      ) : null}
      <Page
        side={
          <>
            <Panel title={t("sensor.bobinler")} flush testID="sensor-bobin-serit">
              <List>
                {coils.map((c) => <CoilRow key={c.id} coil={c} points={sensorHistory[c.id] ?? []} showTemperature={showTemperature} showCurrent={showCurrent} />)}
              </List>
            </Panel>
            {noDevice ? null : <CabinSensorCard table />}
          </>
        }
      >
        {noDevice ? (
          <Panel testID="sensor-cihaz-yok">
            <View style={s.empty}>
              <Unplug color={colors.warn} size={d.space.xxl + d.space.lg} />
              <Text style={s.emptyTitle}>{t("sensor.bos.baslik")}</Text>
              <Text style={s.emptyText}>{t("sensor.bos.metin")}</Text>
            </View>
          </Panel>
        ) : (
          <>
            {temperatureKey ? chart("objectTemp", temperatureKey, t("sensor.sicaklik"), true, !fieldKey) : null}
            {fieldKey ? chart("magneticMt", fieldKey, fieldTitle, !temperatureKey, !temperatureKey) : null}
          </>
        )}
      </Page>
    </View>
  );
}

function ChartPanel({ field, coilKey, title, badge, alone, ...chart }: {
  field: ChartField;
  /** Çizilecek bobinler, "6,8": aynı küme her çizimde aynı kalsın. */
  coilKey: string;
  title: string;
  badge: ReactNode;
  /** Ekranda tek grafik var: yer onun. */
  alone: boolean;
} & Pick<ComponentProps<typeof RealtimeChart>, "history" | "pencere" | "onAralikSec" | "emptyHint">) {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const { height } = useResponsive();
  const [width, setWidth] = useState(0); // kabın GERÇEK eni ölçülmeden çizilmez
  const coils = useMemo(() => new Set(coilKey.split(",").map(Number)), [coilKey]);
  const name = useCallback(
    (id: number) => (field === "magneticMt" && kabinSensoruKanaliMi(id) ? t("sensor.kabin") : t("kontrol.bobin.baslik", { id })),
    [field, t],
  );
  return (
    <Panel title={title} action={badge}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID={`sensor-chart-${field}`}>
        {width > 0 ? (
          <RealtimeChart {...chart} field={field} visibleCoils={coils} name={name} width={width} height={phone ? 190 : Math.max(190, Math.round(height * (alone ? 0.42 : 0.26)))} />
        ) : null}
      </View>
    </Panel>
  );
}

function CoilRow({ coil: c, points, showTemperature, showCurrent }: { coil: Coil; points: SensorDataPoint[]; showTemperature: boolean; showCurrent: boolean }) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const latest = points[points.length - 1];
  const value = (field: "magneticMt" | "objectTemp" | "currentA", digits: number, unit: string) => `${ondalikMetni(Number(latest?.[field] ?? c[field]), digits)} ${unit}`;
  const unverified = !kabinSensoruKanaliMi(c.id) && c.alanDogrulanamadi === true; // TD2: değer yerine nedeni
  const unreliable = showCurrent && c.akimGuvenilmez === true; // TD5
  const hasTemperature = measures(c, "objectTemp");
  const hot = hasTemperature && Number(latest?.objectTemp ?? c.objectTemp) > HOT;
  const details = [
    c.running && c.frequencyHz ? `${measureText(c.frequencyHz)} Hz` : null,
    c.running && c.dutyCycle ? `${t("kontrol.bobin.duty")} ${t("ai.ortak.yuzde", { deger: c.dutyCycle })}` : null,
    measuresOwnField(c) && !unverified ? `${t("sensor.alanSonda")} ${value("magneticMt", 2, "mT")}` : null,
    showCurrent && !unreliable && measures(c, "currentA") ? `${t("sensor.akim")} ${value("currentA", 3, "A")}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <View style={s.row} testID={`sensor-serit-${c.id}`}>
      <View style={s.rowLine}>
        <Text style={[s.name, s.rowName]}>{t("kontrol.bobin.baslik", { id: c.id })}</Text>
        {/* ⚠️ ÇALIŞAN (enerjili) bobin bağlantısı düşse de "çalışıyor" der: "bağlı değil" diye boşta sanılmaz (İG-6.92 KARŞIT). */}
        <Text style={[s.state, c.running ? s.running : c.connected ? null : s.missing]}>
          {c.running ? t("sensor.serit.calisiyor") : c.connected ? t("sensor.serit.hazir") : t("sensor.serit.bagliDegil")}
        </Text>
        {showTemperature ? (
          <>
            {hasTemperature ? (d.phone ? null : <Trend points={points} />) : <Text style={s.details}>{t("sensor.sensorYok")}</Text>}
            <Text style={[s.value, hot && s.hot]}>{hasTemperature ? value("objectTemp", 1, "°C") : "—"}</Text>
          </>
        ) : null}
      </View>
      {/* Kendi satırında: ad sütununa sığmayıp üçe bölünüyordu. */}
      {details ? <Text style={s.details}>{details}</Text> : null}
      {unverified ? <Text style={s.warning}>{alanDogrulanamadiMetni()}</Text> : null}
      {unreliable ? <Text style={s.warning}>{akimOlcumuYokMetni()}</Text> : null}
    </View>
  );
}

/** Son sıcaklıkların küçük çizgisi: yönü gösterir, sayı yanında yazar. */
function Trend({ points }: { points: SensorDataPoint[] }) {
  const d = useDesign();
  const width = d.space.xxl * 2.5, height = d.space.xl;
  const values = points.filter((p) => alanGosterilebilir({ measuredFields: p.olculen }, "objectTemp")).slice(-TREND_POINTS).map((p) => p.objectTemp);
  const min = Math.min(...values), range = Math.max(...values) - min || 1;
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {values.length > 1 ? (
        <Polyline
          points={values.map((v, i) => `${(i / (values.length - 1)) * width},${2 + (1 - (v - min) / range) * (height - 4)}`).join(" ")}
          fill="none" stroke={colors.data} strokeWidth={1.5} strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    screen: { width: "100%", maxWidth: d.layout.max, alignSelf: "center", gap: d.layout.gap },
    bar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    hint: { flex: 1, minWidth: 200, color: colors.textSecondary, fontSize: d.type.small, textAlign: "right" },
    selected: { color: colors.text, fontSize: d.type.body, fontVariant: ["tabular-nums"] },
    empty: { alignItems: "center", justifyContent: "center", gap: d.space.md, minHeight: d.phone ? 220 : 380, alignSelf: "center", maxWidth: d.layout.dialog },
    emptyTitle: { color: colors.text, fontSize: d.type.section, fontWeight: "600", textAlign: "center" },
    emptyText: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    row: { justifyContent: "center", gap: d.space.xs, minHeight: d.control.min + d.space.sm, paddingVertical: d.space.xs, paddingHorizontal: d.layout.pad },
    rowLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    rowName: { flex: 1, minWidth: d.type.body * 5 },
    name: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    details: { color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
    state: { flexGrow: 1, color: colors.textSecondary, fontSize: d.type.body },
    running: { color: colors.accent, fontWeight: "600" },
    missing: { color: colors.warn },
    value: { minWidth: d.type.body * 4.6, textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    hot: { color: colors.dangerText },
    warning: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
  });
