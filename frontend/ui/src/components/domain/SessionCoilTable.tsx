// Author: mertaygn, cglrgrkn
/**
 * Seansın bobin çalışmaları (tasarım s. 38, 143): geniş pencerede tam tablo, dar pencerede ve büyük yazıda bobin başına bir satır; ikisi de yana
 * kaymaz, hiçbir değer kesilmez.
 *
 * NOT (D6.24 · B-6.11): 7 bobinin HEPSİ STM'den sürülür; sıcaklık yalnız SENSÖR TAKILI bobinden gelir. Akım (ACS712) Y154 gereği hiçbir kayda
 * yazılmaz. Ölçülmeyen değer boş (—); tablo altı notu bunu söyler (`seans.detay.stmNotu`).
 * Y306 (madde 6): kabin sensörü kanalının alanı BOBİNİN değildir → bobin satırında "—", değer AYRI kabin satırında.
 */
import { Fragment } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { List } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import { etkinBicimYereli, ondalikMetni } from "@/i18n/lang";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { kabinSensoruKanaliMi } from "@/utils/cabinSensor";
import { measureText } from "@/utils/measureText";
import { kayitYogunlugu, olculenAlanOrt } from "@/utils/intensityView";
import { runSeconds } from "@/utils/sessionTime";

export interface CoilRunSummary {
  sample_count?: number;
  temp_min?: number;
  temp_max?: number;
  temp_avg?: number;
  current_avg?: number;
  field_avg?: number;
  /** CH3 · Y152: `field_avg` TD2 öncesi firmware'in ~5× ölçeğinden ÷5 düzeltildi → orijinal + not (backend tek kaynak). */
  field_avg_orijinal?: number | null;
  alan_duzeltme?: string;
  alan_notu?: string;
}

export interface CoilRun {
  coil_id?: number;
  hw_type?: string;
  started_epoch?: number;
  ended_epoch?: number;
  duration_seconds?: number;
  frequency_hz?: number;
  duty_percent?: number;
  phase?: number;
  intensity_mt?: number;
  summary?: CoilRunSummary | null;
}

const NONE = "—";

/** Y295: saat etkin dilin biçiminde. */
function clockText(epoch?: number): string {
  if (!epoch || !Number.isFinite(epoch)) return NONE;
  return new Date(epoch * 1000).toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function durationText(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return NONE;
  const total = runSeconds(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? i18n.t("seans.detay.sureDkSn", { m, s }) : i18n.t("seans.detay.sureSn", { s });
}

const degrees = (v?: number): string => (Number.isFinite(v) ? ondalikMetni(v as number, 1) : NONE);

/**
 * ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "seans detayında donanım eps kalmış ve bobin 8 de görünüyor ama aslında çalışmıyor, 7 bobinli sistem."
 * Yeni seansta bobin 8 kaydı YAZILMAZ; ESKİ kayıtlar durur (seans geçmişi tıbbi kayıttır) ve gizlenmez, ETİKETLENİR: "ESP (sökülü)".
 */
const removedHardware = (run: CoilRun): boolean => (run.hw_type || "").toLowerCase() === "esp";
function hardwareText(run: CoilRun): string {
  if (removedHardware(run)) return i18n.t("seans.detay.espSokulu");
  return run.hw_type ? run.hw_type.toUpperCase() : NONE;
}

/** Kabin sensörü kanalının koşularındaki alan ortalaması (süre ağırlıklı) + ÷5 notu; alan ölçülmediyse null. */
function cabinField(runs: CoilRun[]): string | null {
  const k = runs.filter((r) => kabinSensoruKanaliMi(r.coil_id) && Number.isFinite(r.summary?.field_avg as number));
  if (!k.length) return null;
  const weights = k.map((r) => (Number(r.duration_seconds) > 0 ? Number(r.duration_seconds) : 1));
  const average = k.reduce((sum, r, i) => sum + (r.summary?.field_avg as number) * weights[i], 0) / weights.reduce((a, b) => a + b, 0);
  return `${olculenAlanOrt(average)}${k.some((r) => r.summary?.alan_notu) ? " *" : ""}`;
}

/** Bir çalışmanın yazıları: tablo ile satır listesi AYNI değerleri gösterir. */
function useRunTexts() {
  const { t } = useTranslation();
  return (run: CoilRun) => ({
    id: run.coil_id ?? 0,
    name: t("seans.detay.bobinNo", { no: run.coil_id || NONE }),
    start: clockText(run.started_epoch),
    duration: durationText(run.duration_seconds),
    frequency: run.frequency_hz != null ? `${measureText(run.frequency_hz)} Hz` : NONE,
    duty: run.duty_percent != null ? t("ai.ortak.yuzde", { deger: run.duty_percent }) : NONE, // Y306: yüzde işaretinin yeri dile göre
    // D1.89 · B-6.27: reçete (kayıt) ile koşunun ÖLÇÜLEN alan ortalaması AYRI; CH3 · Y152: ÷5 düzeltilmiş değer " *" ile işaretli.
    recorded: kayitYogunlugu(run.intensity_mt),
    measured: kabinSensoruKanaliMi(run.coil_id) ? NONE : `${olculenAlanOrt(run.summary?.field_avg)}${run.summary?.alan_notu ? " *" : ""}`,
    hardware: hardwareText(run),
    average: degrees(run.summary?.temp_avg),
    highest: degrees(run.summary?.temp_max),
    removed: removedHardware(run),
  });
}

/** `wide`: tam tablo sığıyor. */
export function SessionCoilTable({ runs, wide }: { runs: CoilRun[]; wide: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const cabin = cabinField(runs);
  const correction = runs.find((r) => r.summary?.alan_notu)?.summary?.alan_notu;
  return (
    <Section title={t("seans.detay.bobinCalismalari")} action={wide || !runs.length ? undefined : <Text style={s.note}>{t("seans.detay.ortSicaklik")}</Text>}>
      {runs.length === 0 ? <Text style={s.empty}>{t("seans.detay.bobinKaydiYok")}</Text> : wide ? <WideTable runs={runs} cabin={cabin} /> : <NarrowList runs={runs} cabin={cabin} />}
      <Text style={s.note}>{t("seans.detay.stmNotu")}</Text>
      {cabin ? (
        <Text style={s.note} testID="seans-kabin-sensoru-notu">{`${t("kontrol.kabinSensoru.baslik")}: ${t("kontrol.kabinSensoru.aciklama")}`}</Text>
      ) : null}
      {/* CH3 · Y152: eski firmware'in ~5× ölçtüğü alan ÷5 düzeltildiyse NEDEN ve KAPSAM söylenir (yalnız o seanslarda). */}
      {correction ? <Text style={s.note} testID="seans-alan-duzeltme-notu">{t("seans.detay.alanDuzeltmeNotu", { alan_notu: correction })}</Text> : null}
      {/* Uyarı YALNIZ sökülü donanım satırı olan eski seansta: her seansın altında duran uyarı okunmaz olur. */}
      {runs.some(removedHardware) ? <Notice tone="warn" text={t("seans.detay.sokuluUyari")} testID="seans-sokulu-uyarisi" /> : null}
    </Section>
  );
}

function WideTable({ runs, cabin }: { runs: CoilRun[]; cabin: string | null }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const texts = useRunTexts();
  const hardware = runs.some(removedHardware); // bugün bütün bobinler aynı karttan sürülür; sütun yalnız eski kayıtta bir şey söyler
  const { coil, start, duration, frequency, duty, recorded } = s;
  const cabinName = [coil, start, duration, frequency, duty, recorded].reduce((sum, c) => sum + c.flexBasis, 0);
  return (
    <View>
      <View style={[s.row, s.head]}>
        <Text style={[s.th, s.coil]}>{t("ai.pro.tablo.bobin")}</Text>
        <Text style={[s.th, s.start]}>{t("seans.detay.baslangic")}</Text>
        <Text style={[s.th, s.duration]}>{t("kontrol.sinir.sure")}</Text>
        <Text style={[s.th, s.frequency]}>{t("kontrol.bobin.frekans")}</Text>
        <Text style={[s.th, s.duty]}>{t("kontrol.bobin.duty")}</Text>
        <Text style={[s.th, s.recorded]}>{t("seans.detay.siddetKayit")}</Text>
        <Text style={[s.th, s.measured]}>{t("seans.detay.alanOlculen")}</Text>
        {hardware ? <Text style={[s.th, s.hardware]}>{t("ana.donanim")}</Text> : null}
        <Text style={[s.th, s.average]}>{t("seans.detay.ortC")}</Text>
        <Text style={[s.th, s.highest]}>{t("seans.detay.maksC")}</Text>
      </View>
      {runs.map((run, i) => {
        const x = texts(run);
        return (
          <View key={`${x.id}-${run.started_epoch ?? i}`} style={[s.row, x.removed && s.removed]} testID={`seans-bobin-satiri-${x.id}`}>
            <Text style={[s.td, s.name, s.coil]}>{x.name}</Text>
            <Text style={[s.td, s.start]}>{x.start}</Text>
            <Text style={[s.td, s.duration]}>{x.duration}</Text>
            <Text style={[s.td, s.frequency]}>{x.frequency}</Text>
            <Text style={[s.td, s.duty]}>{x.duty}</Text>
            <Text style={[s.td, s.recorded]}>{x.recorded}</Text>
            <Text style={[s.td, s.measured]} testID={`seans-bobin-olculen-alan-${x.id}`}>{x.measured}</Text>
            {hardware ? <Text style={[s.td, s.hardware]}>{x.hardware}</Text> : null}
            <Text style={[s.td, s.average]}>{x.average}</Text>
            <Text style={[s.td, s.highest]}>{x.highest}</Text>
          </View>
        );
      })}
      {cabin ? (
        <View style={s.row} testID="seans-kabin-sensoru-satiri">
          <Text style={[s.td, s.name, s.coil, { flexGrow: cabinName, flexBasis: cabinName }]}>{t("kontrol.kabinSensoru.baslik")}</Text>
          <Text style={[s.td, s.measured]} testID="seans-kabin-sensoru-alan">{cabin}</Text>
          {hardware ? <Text style={s.hardware} /> : null}
          <Text style={s.average} />
          <Text style={s.highest} />
        </View>
      ) : null}
    </View>
  );
}

/** Dar pencere: ad, ayar ve ortalama sıcaklık ilk satırda; saat, süre ve ölçülen öteki değerler altında (ölçülmeyen yazılmaz). */
function NarrowList({ runs, cabin }: { runs: CoilRun[]; cabin: string | null }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const texts = useRunTexts();
  return (
    <List>
      {runs.map((run, i) => {
        const x = texts(run);
        const more: [string, string][] = [
          [x.start, "start"],
          [x.duration, "duration"],
          [x.highest === NONE ? NONE : t("seans.detay.maksSicaklik", { deger: x.highest }), "highest"],
          [x.recorded === NONE ? NONE : `${t("seans.detay.siddetKayit")}: ${x.recorded}`, "recorded"],
          [x.measured === NONE ? NONE : `${t("seans.detay.alanOlculen")}: ${x.measured}`, "measured"],
          [x.removed ? x.hardware : NONE, "hardware"],
        ];
        return (
          <View key={`${x.id}-${run.started_epoch ?? i}`} style={[s.item, x.removed && s.removed]} testID={`seans-bobin-satiri-${x.id}`}>
            <View style={s.line}>
              <Text style={[s.itemText, s.name, s.itemName]}>{x.name}</Text>
              <View style={s.settings}>
                <Text style={s.itemMuted}>{x.frequency}</Text>
                <Text style={s.itemMuted}>·</Text>
                <Text style={s.itemMuted}>{`${t("kontrol.bobin.duty")} ${x.duty}`}</Text>
              </View>
              <Text style={[s.itemText, s.itemValue]}>{x.average === NONE ? NONE : t("seans.detay.derece", { deger: x.average })}</Text>
            </View>
            <View style={s.settings}>
              {more.filter(([text]) => text !== NONE).map(([text, key], j) => (
                <Fragment key={key}>
                  {j > 0 ? <Text style={s.note}>·</Text> : null}
                  <Text style={s.note} testID={`seans-bobin-${key}-${x.id}`}>{text}</Text>
                </Fragment>
              ))}
            </View>
          </View>
        );
      })}
      {cabin ? (
        <View style={[s.item, s.line]} testID="seans-kabin-sensoru-satiri">
          <Text style={[s.itemText, s.name, s.itemName]}>{t("kontrol.kabinSensoru.baslik")}</Text>
          <Text style={s.itemText} testID="seans-kabin-sensoru-alan">{cabin}</Text>
        </View>
      ) : null}
    </List>
  );
}

/** En uzun başlığın ya da değerin tarayıcıda ölçülen genişliği (12 px yazıda, TR ile EN'in büyüğü). Toplamı 900 px'lik pencereye sığar (BG28). */
const TEXT_PX = { coil: 45, start: 59, duration: 72, frequency: 64, duty: 36, recorded: 148, measured: 101, hardware: 70, average: 45, highest: 54 };

/** Boş yer sütunlara genişlikleri oranında dağılır; satırlar ayrı kutu olsa da sütunlar aynı hizada kalır. */
const column = (d: Design, px: number, textAlign: "left" | "right" = "right") => {
  const width = Math.ceil((px * d.type.small) / 12) + 2 * d.space.sm;
  return { flexGrow: width, flexShrink: 1, flexBasis: width, minWidth: 0, paddingHorizontal: d.space.sm, textAlign };
};

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line },
    head: { borderTopWidth: 0 },
    th: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    td: { color: colors.text, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
    name: { fontWeight: "600" },
    removed: { opacity: 0.7 },
    coil: column(d, TEXT_PX.coil, "left"),
    start: column(d, TEXT_PX.start, "left"),
    duration: column(d, TEXT_PX.duration, "left"),
    frequency: column(d, TEXT_PX.frequency),
    duty: column(d, TEXT_PX.duty),
    recorded: column(d, TEXT_PX.recorded),
    measured: column(d, TEXT_PX.measured),
    hardware: column(d, TEXT_PX.hardware),
    average: column(d, TEXT_PX.average),
    highest: column(d, TEXT_PX.highest),
    note: { color: colors.textSecondary, fontSize: d.type.small },
    empty: { color: colors.textSecondary, fontSize: d.type.body },
    item: { paddingVertical: d.space.sm, gap: 2 },
    line: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: d.space.md },
    settings: { flexDirection: "row", flexWrap: "wrap", columnGap: d.space.xs },
    itemName: { flexGrow: 1 },
    itemText: { color: colors.text, fontSize: d.type.body, fontVariant: ["tabular-nums"] },
    itemMuted: { color: colors.textSecondary, fontSize: d.type.body, fontVariant: ["tabular-nums"] },
    itemValue: { minWidth: 5 * d.type.body, textAlign: "right" },
  });
