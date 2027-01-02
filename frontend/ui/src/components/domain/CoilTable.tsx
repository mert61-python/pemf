// Author: mertaygn, cglrgrkn
/**
 * Bobin Durumları — yedi bobin TEK tabloda (tasarım s. 11, 12, 146). Boştayken: durum · senkron · frekans · alan · sıcaklık; bir bobin
 * çalışırken: durum · frekans · duty · faz · sıcaklık (ölçülen alan varsa o da). Telefonda satır iki katlı: ayrıntı adın altında.
 *
 * Değerler: ölçülmeyen "—", 0 uydurulmaz (Y6, D1.67); kazancı doğrulanmamış sensörün alanı yazılmaz, nedeni yazılır (TD2). Kartın UYGULADIĞI
 * duty istenenden farklıysa ya da kart bildirmediyse yanında söylenir (Y69) — 0 gerçek değerdir. Bu tablo ACİL DURDUR'un yaşadığı ekranda
 * çizilir: sayı olmayan bir değer (`undefined`, metin, NaN) ekranı çökertemez.
 */
import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Activity, Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/Badge";
import { List } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { ondalikMetni } from "@/i18n/lang";
import { gorunurBobinler, stmBobiniMi } from "@/services/coilVisibility";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import type { CoilStatus } from "@/types/domain";
import { alanGosterilebilir } from "@/utils/fieldRead";
import { measureText } from "@/utils/measureText";

/** Dar kapta tablo iki katlı satıra döner (2.4.5 #Z13: eşik yazıyla büyür; 2560'ta "Bobin 2" ile "Frekans" sütununa sığmıyordu). */
const WIDE_TABLE_MIN = 560;

function toNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

function text(v: unknown, digits: number, unit: string): string {
  const n = toNumber(v);
  return n === null ? "—" : `${ondalikMetni(n, digits)}${unit}`;
}

export function CoilTable({ coils: all, dimmed = false, stopUnconfirmed = false, stopPending = false, note }: {
  coils: CoilStatus[];
  /** Bağlantı yok: değerler son bilinenler, soluk çizilir. */
  dimmed?: boolean;
  /** ACİL DURDUR'un durdurduğu doğrulanmadı: çalışmıyor görünen bobin "Hazır" değil "Doğrulanamadı" yazar (GK6 YENİ-A19). */
  stopUnconfirmed?: boolean;
  /** Durdurma gönderildi, kartın yanıtı bekleniyor (`useStopProofWait`): bobin henüz "Hazır" değil "Durduruluyor…" yazar. */
  stopPending?: boolean;
  /** Tablonun üstünde: "Son bilinen değerler · 14:20". */
  note?: ReactNode;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const coils = gorunurBobinler(all);
  const { contentWidth } = useResponsive();
  const [width, setWidth] = useState(contentWidth); // tablonun kendi eni: yan sütun varken pencereden dardır
  const wide = width >= WIDE_TABLE_MIN * useDesign().scale;
  const running = coils.filter((c) => c.running).length;
  const connected = coils.filter((c) => c.connected).length;
  const showField = running === 0 || coils.some((c) => c.alanDogrulanamadi || alanGosterilebilir(c, "magneticMt"));

  const percent = (v: unknown, digits: number) => {
    const n = toNumber(v);
    return n === null ? "—" : t("ai.ortak.yuzde", { deger: ondalikMetni(n, digits) });
  };
  const applied = (c: CoilStatus): string | null => {
    const real = typeof c.dutyEtkin === "number" && Number.isFinite(c.dutyEtkin) ? c.dutyEtkin : null;
    if (real === null) return t("kontrol.bobin.uygulanan", { uygulanan: "—" });
    return Math.abs(real - (toNumber(c.dutyCycle) ?? NaN)) < 0.05 ? null : t("kontrol.bobin.uygulanan", { uygulanan: percent(real, 1) });
  };
  const status = (c: CoilStatus) =>
    c.running ? t("kontrol.bobin.calisiyor")
      : !c.connected ? t("kontrol.bobin.offline")
        : stopUnconfirmed ? t("kontrol.bobin.dogrulanamadi")
          : stopPending ? t("kontrol.ekran.durduruluyor") : t("kontrol.bobin.hazir");
  const sync = (c: CoilStatus) =>
    !c.connected ? t("kontrol.bobin.veriBekleniyor")
      : c.stm32Driven || stmBobiniMi(c.id) ? t("kontrol.bobin.kablolu") : t("kontrol.bobin.kablosuz");
  const frequency = (c: CoilStatus) => {
    const hz = c.running ? toNumber(c.frequencyHz) : null;
    return hz === null ? "—" : `${measureText(hz)} Hz`;
  };
  const phase = (c: CoilStatus) => (c.running ? text(c.phase, 0, "°") : "—");
  const field = (c: CoilStatus) => (!c.alanDogrulanamadi && alanGosterilebilir(c, "magneticMt") ? text(c.magneticMt, 2, " mT") : "—");
  const temperature = (c: CoilStatus) => (alanGosterilebilir(c, "objectTemp") ? text(c.objectTemp, 1, " °C") : "—");
  const fieldNote = (c: CoilStatus) => (c.alanDogrulanamadi ? t("kontrol.bobin.sensorDogrulanamadi") : null);

  const statusCell = (c: CoilStatus) => (
    <View style={s.status}>
      <View style={[s.dot, c.running ? s.dotRunning : (!c.connected || stopUnconfirmed) && s.dotMissing]} />
      <Text style={[s.value, c.running ? s.running : c.connected && !stopUnconfirmed ? s.quiet : s.missing]}>{status(c)}</Text>
    </View>
  );
  const cell = (value: string, style: object, extra?: string | null) => (
    <View style={style}>
      <Text style={[s.value, s.number]}>{value}</Text>
      {extra ? <Text style={[s.extra, s.number]}>{extra}</Text> : null}
    </View>
  );

  const badge = running > 0
    ? <Badge label={t("kontrol.bobin.calisanSayisi", { sayi: running })} icon={<Activity />} />
    : <Badge label={t("ana.bagliSayisi", { bagli: connected, toplam: coils.length })} tone={connected < coils.length ? "warn" : "good"} icon={connected < coils.length ? undefined : <Check />} />;

  const row = (c: CoilStatus) => {
    const name = <Text style={[s.value, s.name]}>{t("kontrol.bobin.baslik", { id: c.id })}</Text>;
    if (!wide) {
      const details = c.running
        ? [frequency(c), `${t("kontrol.bobin.duty")} ${percent(c.dutyCycle, 0)}`, phase(c), applied(c), showField ? field(c) : null, fieldNote(c)]
        : [c.connected ? null : sync(c), field(c) === "—" ? null : field(c), fieldNote(c)];
      const line = details.filter(Boolean).join(" · ");
      return (
        <View key={c.id} style={s.narrowRow} testID={`coil-row-${c.id}`}>
          <View style={s.narrowName}>
            {name}
            {line ? <Text style={s.extra}>{line}</Text> : null}
          </View>
          {statusCell(c)}
          {/* Dar tabloda sütun başlığı yok: adsız "%20" ve "—" ne olduğu anlaşılmadan duruyordu. Ölçülen sıcaklık birimiyle yazar. */}
          {temperature(c) === "—" ? null : cell(temperature(c), s.narrowTemperature)}
        </View>
      );
    }
    return (
      <View key={c.id} style={s.row} testID={`coil-row-${c.id}`}>
        <View style={s.colName}>{name}</View>
        <View style={s.colStatus}>{statusCell(c)}</View>
        {running > 0 ? null : <Text style={[s.colSync, s.value]}>{sync(c)}</Text>}
        {cell(frequency(c), s.colNumber)}
        {running > 0 ? cell(c.running ? percent(c.dutyCycle, 0) : "—", s.colNumber, c.running ? applied(c) : null) : null}
        {running > 0 ? cell(phase(c), s.colNumber) : null}
        {showField ? cell(field(c), s.colNumber, fieldNote(c)) : null}
        {cell(temperature(c), s.colTemperature)}
      </View>
    );
  };
  const head = (label: string, style: object, number = false) => <Text style={[style, s.head, number && s.number]}>{label}</Text>;

  return (
    <Panel title={t("ana.bobinDurumlari")} action={badge} flush testID="coil-table">
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>{note}</View>
      {coils.length === 0 ? (
        <Text style={s.empty}>{t("ana.bobinVerisiBekleniyor")}</Text>
      ) : (
        <View style={dimmed && s.dimmed} testID="coil-table-values">
          {wide ? (
            <View style={[s.row, s.headRow]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {head(t("kontrol.bobin.sutunBobin"), s.colName)}
              {head(t("kontrol.bobin.sutunDurum"), s.colStatus)}
              {running > 0 ? null : head(t("kontrol.bobin.sutunSenkron"), s.colSync)}
              {head(t("kontrol.bobin.frekans"), s.colNumber, true)}
              {running > 0 ? head(t("kontrol.bobin.duty"), s.colNumber, true) : null}
              {running > 0 ? head(t("kontrol.bobin.faz"), s.colNumber, true) : null}
              {showField ? head(t("kontrol.bobin.alan"), s.colNumber, true) : null}
              {head(t("kontrol.bobin.sicaklik"), s.colTemperature, true)}
            </View>
          ) : null}
          <List>{coils.map(row)}</List>
        </View>
      )}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    dimmed: { opacity: 0.45 },
    empty: { color: colors.textSecondary, fontSize: d.type.body, padding: d.layout.pad },
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min, paddingVertical: d.space.xs, paddingHorizontal: d.layout.pad },
    headRow: { borderBottomWidth: 1, borderBottomColor: colors.line },
    head: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "600" },
    colName: { flex: 1.1, minWidth: 0 },
    colStatus: { flex: 1.3, minWidth: 0 },
    colSync: { flex: 1.5, minWidth: 0 },
    colNumber: { flex: 1, minWidth: 0 },
    // GK6 YENİ-A18: en uzun başlık ("Temperature") sözcük ortasından bölünmesin.
    colTemperature: { flex: 1, minWidth: d.type.small * 7.6 },
    value: { color: colors.text, fontSize: d.type.body - 1 },
    name: { fontWeight: "600" },
    number: { textAlign: "right", fontVariant: ["tabular-nums"] },
    extra: { color: colors.textSecondary, fontSize: d.type.small },
    status: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    dot: { width: d.space.sm, height: d.space.sm, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.textSecondary },
    dotRunning: { backgroundColor: colors.accent, borderColor: colors.accent },
    dotMissing: { borderColor: colors.warn },
    running: { color: colors.accent, fontWeight: "600" },
    quiet: { color: colors.textSecondary },
    missing: { color: colors.warn },
    narrowRow: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min, paddingVertical: d.space.xs, paddingHorizontal: d.layout.pad },
    narrowName: { flex: 1, minWidth: 0 },
    narrowTemperature: { minWidth: d.space.xxl * 2 },
  });
