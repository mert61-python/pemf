// Author: mertaygn, cglrgrkn
/**
 * Seans Detayı (tasarım s. 38, 94, 143): Geçmiş'te bir seansın tamamı — özet, bobin çalışmaları (`SessionCoilTable`), sıcaklık ve manyetik alan
 * grafikleri (`SessionMeasureChart`), not ve kabin sensörünün konum dilimleri. Veri: GET /api/history/{session_id}/details.
 * Geniş pencerede özet sütunlarda, düğmeler başlıkta; dar pencerede ve büyük yazıda özet satırlarda, düğmeler altta.
 */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { FileText, Sheet } from "lucide-react-native";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { PositionSlices } from "@/components/domain/PositionSlices";
import { SessionCoilTable, type CoilRun } from "@/components/domain/SessionCoilTable";
import { SessionMeasureChart, toSeries } from "@/components/domain/SessionMeasureChart";
import { Button } from "@/components/ui/Button";
import { List, ListSkeleton } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Panel";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { apiGet } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { downloadFileWithAuth } from "@/services/downloadFile";
import type { KonumDilimi, SensorKonumuKaydi } from "@/services/sensorPos";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { baslatmaTuruOku } from "@/types/domain";
import { bobinAyarOzeti, type BobinAyarAraligi } from "@/utils/coilSettingSpan";
import { kabinSensoruKanaliMi } from "@/utils/cabinSensor";
import { personTerm } from "@/utils/patientScope";
import { nameText, noteText } from "@/utils/removedValue";
import { hedefEtiketi, modEtiketi, nedenliDurum, surusAmaciEtiketi } from "@/utils/sessionValueTag";
import { kisaSeansSaniyesi } from "@/utils/sessionTime";
import { tarihMetni } from "@/utils/dateFormat";

/** Tam tablo 900 px'lik pencereye sığar; pencere için bundan dar ekranda satır düzenine geçilir. */
export const WIDE_DETAIL_MIN = 960;

const STATUS_ANAHTARLARI: Record<string, string> = {
  completed: "seans.durum.completed",
  active: "seans.durum.active",
  running: "seans.durum.running",
  in_progress: "seans.durum.in_progress",
  pending: "seans.durum.pending",
  stopped: "seans.durum.stopped",
  interrupted: "seans.durum.interrupted",
  aborted_recovered: "seans.durum.aborted_recovered",
  cancelled: "seans.durum.cancelled",
  canceled: "seans.durum.canceled",
  error: "seans.durum.error",
  failed: "seans.durum.failed",
  success: "seans.durum.success",
  // ⚠️ SON-O.1 (22-SON inceleme): üretimde YAZILAN üç durum bu haritada yoktu (geçmiş ekranında vardı) → "Durum" satırında ham
  // "Emergency_stopped" görünüyordu. Kapı: backend/server/tests/test_session_status_tag.py (modal haritası = Python `DURUM_ETIKETLERI`).
  emergency_stopped: "seans.durum.emergency_stopped",
  aborted_due_to_power: "seans.durum.aborted_due_to_power",
  hardware_rejected: "seans.durum.hardware_rejected",
  // Y207 (S-D5.3): kanıtı 3 açılış boyunca okunamayan seans — süre / doz bilinmiyor (uydurulmadı).
  aborted_duration_unknown: "seans.durum.aborted_duration_unknown",
};

function statusEtiketi(status?: string, neden?: string | null, kapanis?: string | null): string {
  if (!status) return i18n.t("ai.deger.unknown");
  const key = status.toLowerCase();
  const anahtar = STATUS_ANAHTARLARI[key];
  // YS2 a (B1): AI Pro durdurma nedeni → "Durduruldu (plaka kaydı)" (PDF / CSV ile aynı kaynak ve etiket).
  if (typeof anahtar === "string") return nedenliDurum(i18n.t, i18n.t(anahtar as never) as string, neden, kapanis);
  return status.charAt(0).toUpperCase() + status.slice(1);
}

interface SessionInfo {
  id?: string | number;
  session_date?: string;
  start_time?: string;
  end_time?: string;
  duration_minutes?: number;
  /** BG60: AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
  /** GK6 YENİ-C2: başlangıç / bitiş damgasının farkı (sn); damgasız eski kayıtta null. */
  damga_sn?: number | null;
  started_epoch?: number;
  ended_epoch?: number;
  treatment_mode?: string;
  target_condition?: string;
  operator_name?: string;
  patient_name?: string;
  patient_notes?: string;
  session_status?: string;
  /** YS2 a (B1): AI Pro durdurma nedeni kodu (`plaka_kaydi` / `plaka_dogrulanamadi` / `hedef_kaybi`); yoksa null. */
  durdurma_nedeni?: string | null;
  /** KA KP13 (istem 112): AI Pro sürüş amacı kodu (`odakli` / `en_yuksek`); eski / AI Pro dışı kayıtta null. */
  odak_amac?: string | null;
  /** KA KP14 (istem 112): durdurmadan sonra seansı operatör kapattıysa "operator" (zincir); yoksa null. */
  kapanis_nedeni?: string | null;
  /** CH3 · Y152: seansın ölçülen alanı ÷5 düzeltildiyse not (backend `database/mt_duzeltme.NOT_METNI`); değilse boş. */
  alan_notu?: string;
  /** KT1b (istem 89 · Y402): Kontrol'ün hangi Başlat'ı ("toplu" / "bobin"); eski / Otomatik / AI Pro kaydında null. */
  baslatma_turu?: string | null;
  /** KT1b: bobin başına PLANLANAN frekans / duty / faz / süre aralıkları ([en az, en çok]); yoksa null. */
  bobin_ayar_araligi?: BobinAyarAraligi | null;
}

interface SensorSample {
  coil_id?: number;
  sample_ts?: number;
  temperature_c?: number;
  ambient_temp_c?: number;
  current_a?: number;
  magnetic_field_mt?: number;
  coil_run_id?: number | string;
  sample_count?: number;
}

interface SessionDetails {
  session?: SessionInfo | null;
  coil_runs?: CoilRun[] | null;
  sensor_samples?: SensorSample[] | null;
  /** Y308: kabin sensörü konum girişleri + dilimleri (YALNIZ giriş varsa gelir). */
  sensor_konumlari?: SensorKonumuKaydi[] | null;
  konum_dilimleri?: KonumDilimi[] | null;
}

const NONE = "—";

export interface SessionDetailModalProps {
  visible: boolean;
  sessionId: string | number | null;
  onClose: () => void;
  /** YS2 b (B6): indirme sonucunu operatöre söyleyen bildirim (üst ekranın `showToast`'u); verilmezse sessiz. */
  bildir?: (m: string, t?: "success" | "error" | "info") => void;
  /** ODD B-4: adı olmayan kaydın gösterim adı (araştırmada "Sahipsiz örnek"); verilmezse "Bilinmeyen Hasta". */
  adsizAd?: string;
  /** Adın önünde yazan sözcük ("Hasta", araştırmada "Örnek"). */
  subject?: string;
  /** Seansın PDF raporu; verilmezse düğmesi çizilmez. */
  onPdf?: (session: { id?: string | number; patient_name?: string }) => void;
}

export function SessionDetailModal({ visible, sessionId, onClose, adsizAd, bildir, subject, onPdf }: SessionDetailModalProps) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= WIDE_DETAIL_MIN && fontScale <= 1.1;
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<SessionDetails | null>(null);
  // Y308: konum girişi eklenince / silinince detay yeniden yüklenir (dilimler backend'de hesaplanır).
  const [surum, setSurum] = useState(0);
  // INC-D-68 (Y221): telefonda bu pencere kabuğun ACİL DURDUR'unu örter → sürüşte / belirsizlikte çizilmez, açıksa kapanır.
  const acik = useCloseDialogOnDrive(visible, onClose);

  useEffect(() => {
    if (!visible || sessionId === null || sessionId === undefined) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setDetails(null);
      const data = await apiGet<SessionDetails | null>(`/history/${sessionId}/details`, null);
      if (!cancelled) {
        setDetails(data);
        setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [visible, sessionId, surum]);

  // Yanlış hasta gösterilmez: seans değişince eski seansın yanıtı bir çizim boyunca durur → yalnız GÜNCEL seansa ait yanıt çizilir.
  const current = details?.session != null && String(details.session.id) === String(sessionId) ? details : null;
  const session = current?.session ?? null;
  const samples = current?.sensor_samples ?? [];
  const name = session ? nameText(t, session.patient_name) || adsizAd || t("seans.gecmis.bilinmeyenHasta") : "";
  const note = noteText(t, session?.patient_notes);

  // YS2 b (B6): seansın bobin + konum dilimi tablosu (Y308). Masaüstünde sunucu diske yazar, telefonda paylaşım açılır.
  const csvIndir = () => downloadFileWithAuth(`${serviceConfig.apiBaseUrl}/history/${sessionId}/coil_runs.csv`, `PEMF_Session_${sessionId}_Coils.csv`, bildir);
  const buttons = session ? (
    <>
      {onPdf ? (
        <Button label={t("seans.gecmis.pdf")} accessibilityLabel={t("seans.gecmis.pdfEtiketi")} icon={<FileText />} variant="secondary" grow={!wide} onPress={() => onPdf(session)} testID="seans-detay-pdf" />
      ) : null}
      <Button
        label={d.phone ? t("seans.detay.csvKisa") : t("seans.detay.csv")}
        accessibilityLabel={t("seans.detay.csvEtiketi")}
        icon={<Sheet />}
        variant="secondary"
        grow={!wide}
        onPress={csvIndir}
        testID="seans-detay-csv"
      />
    </>
  ) : null;

  return (
    <ScrollableModalCard
      visible={acik}
      onRequestClose={onClose}
      onClose={onClose}
      align="auto"
      maxWidth={Math.round(d.layout.reading * 1.3)}
      title={[t("seans.detay.baslik"), wide ? name : ""].filter(Boolean).join(" — ")}
      actions={wide ? buttons : undefined}
      footer={!wide && buttons ? <View style={s.buttons}>{buttons}</View> : undefined}
      contentStyle={s.body}
      testID="seans-detay"
    >
      {loading ? (
        <ListSkeleton rows={6} label={t("seans.detay.yukleniyor")} testID="seans-detay-yukleniyor" />
      ) : details === null ? (
        <Notice tone="warn" text={t("seans.detay.yuklenemedi")} action={<Button label={t("ortak.tekrarDene")} variant="secondary" onPress={() => setSurum((n) => n + 1)} testID="seans-detay-tekrar" />} />
      ) : (
        <>
          <Summary session={session} name={name} subject={subject} wide={wide} />
          <SessionCoilTable runs={current?.coil_runs ?? []} wide={wide} />
          <Charts samples={samples} wide={wide}>
            {wide && note ? <Section title={t("hasta.gozlem.notlar")}><Text style={s.text}>{note}</Text></Section> : null}
          </Charts>
          <PositionSlices
            seansId={sessionId as string | number}
            baslangicEpoch={session?.started_epoch ?? null}
            konumlar={current?.sensor_konumlari ?? []}
            dilimler={current?.konum_dilimleri ?? []}
            alanVar={samples.some((x) => kabinSensoruKanaliMi(x.coil_id) && Number.isFinite(x.magnetic_field_mt))}
            onDegisti={() => setSurum((n) => n + 1)}
          />
        </>
      )}
    </ScrollableModalCard>
  );
}

/** Bir özet alanı: birden çok değer "24.12.2026 · 10:00 – 10:30" gibi yan yana yazılır. */
type Field = [label: string, ...values: string[]];

function Summary({ session, name, subject, wide }: { session: SessionInfo | null; name: string; subject?: string; wide: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  if (!session) return <Text style={s.text}>{t("seans.detay.bilgiYok")}</Text>;

  const kisaSn = kisaSeansSaniyesi(session);
  const turu = baslatmaTuruOku(session.baslatma_turu);
  // SHP-14 i + UX-077: tarih listeyle AYNI biçimde (TR 21.12.2026 · EN 21/12/2026).
  const date = tarihMetni(session.session_date);
  const time = session.start_time || session.end_time ? `${session.start_time || NONE} – ${session.end_time || NONE}` : NONE;
  // İstem 110 R1: < 1 dk biten seans "—" değil SANİYE (kayıt dakikayı aşağı yuvarlar) — `kisaSeansSaniyesi`.
  const duration = kisaSn !== null
    ? t("seans.detay.sureSn", { s: kisaSn })
    : session.duration_minutes ? t("ai.pro.onay.sureDk", { duration_minutes: session.duration_minutes }) : NONE;
  const mode = modEtiketi(t, session.treatment_mode || "") || NONE;
  // KT1b (Y402): seans hangi Başlat'la başladı; eski / Otomatik / AI Pro kaydında yazılmaz.
  const started = turu === null ? "" : turu === "toplu" ? t("seans.detay.baslatmaToplu") : t("seans.detay.baslatmaBobin");
  const target: Field = [t("ai.pro.adim.hedef"), hedefEtiketi(t, session.target_condition || "") || NONE];
  const operator: Field = [personTerm().title, nameText(t, session.operator_name) || NONE];
  const status: Field = [t("seans.detay.durum"), statusEtiketi(session.session_status, session.durdurma_nedeni, session.kapanis_nedeni)];
  // KA KP13: AI Pro seansının sürüş amacı · KT1b: bobin başına ayar aralıkları (PDF ile aynı kaynak); yoksa alan yok.
  const purpose: Field = [t("seans.detay.surusAmaci"), surusAmaciEtiketi(t, session.odak_amac)];
  const range: Field = [t("seans.detay.bobinAyari"), session.bobin_ayar_araligi ? bobinAyarOzeti(t, session.bobin_ayar_araligi) : ""];
  const dateLabel = t("seans.detay.tarih");
  const known = ([, value]: Field) => value !== "";
  const measured = ([, value]: Field) => value !== NONE;

  const fields: Field[] = wide
    ? [[dateLabel, date], [t("seans.detay.saat"), time], [t("kontrol.sinir.sure"), duration], [t("seans.detay.mod"), mode], target, ...[operator].filter(measured), status, purpose, [t("seans.detay.baslatma"), started], range]
    : [
        [subject ?? t("hasta.sozluk.klinik.tekil"), name],
        [dateLabel, date, time],
        [t("kontrol.sinir.sure"), duration],
        [started ? `${t("seans.detay.mod")} · ${t("seans.detay.baslatma")}` : t("seans.detay.mod"), mode, started],
        ...[target, operator].filter(measured),
        status,
        purpose,
        range,
        [t("hasta.gozlem.notlar"), noteText(t, session.patient_notes)],
      ];
  const values = (field: Field, style: object) =>
    field.slice(1).filter(Boolean).map((value, i) => (
      <Fragment key={value}>
        {i > 0 ? <Text style={style}>·</Text> : null}
        <Text style={style} testID={field[0] === dateLabel && i === 0 ? "seans-ozet-tarih-metin" : undefined}>{value}</Text>
      </Fragment>
    ));
  const testID = (field: Field) => (field[0] === dateLabel ? "seans-ozet-tarih" : "seans-ozet-deger");
  const shown = fields.filter(known);

  return (
    <>
      {wide ? (
        <View style={s.fields}>
          {shown.map((field) => (
            <View key={field[0]} style={s.field} testID={testID(field)}>
              <Text style={s.label}>{field[0]}</Text>
              {values(field, s.value)}
            </View>
          ))}
        </View>
      ) : (
        <List>
          {shown.map((field) => <ValueRow key={field[0]} label={field[0]} value={<View style={s.values}>{values(field, s.value)}</View>} testID={testID(field)} />)}
        </List>
      )}
      {/* Y207 (S-D5.3): kanıtı 3 açılış boyunca okunamayan seans "süre bilinmiyor" kapanır — süre / doz uydurulmadığı söylenir. */}
      {(session.session_status || "").toLowerCase() === "aborted_duration_unknown" ? (
        <Notice tone="warn" text={t("seans.detay.sureBilinmiyorNotu")} testID="seans-sure-bilinmiyor-notu" />
      ) : null}
    </>
  );
}

/** Geniş pencerede sıcaklık solda; alan ve not sağda. Alan ölçüldüyse iki grafik yeri eşit paylaşır. */
function Charts({ samples, wide, children }: { samples: SensorSample[]; wide: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const temperature = toSeries(samples, (x) => x.temperature_c);
  // OTB T-11: kart sensörünün (MLX90393) dakika ortalaması tepe |B|'si. Yalnız ekranda (PDF bobin özetinde ortalama alanı taşır).
  const field = toSeries(samples, (x) => x.magnetic_field_mt);
  const coil = (no: number) => t("seans.detay.bobinNo", { no });
  return (
    <View style={wide ? s.columns : s.stack}>
      <View style={wide && (field.length ? s.half : s.main)}>
        <Section title={`${t("seans.detay.sicaklikGrafigi")} (°C)`}>
          {temperature.length ? (
            <SessionMeasureChart series={temperature} title={t("seans.detay.sicaklikGrafigi")} unit="°C" digits={1} nameOf={coil} testID="seans-sicaklik-grafigi" />
          ) : (
            <Text style={s.text}>{t("seans.detay.sensorVerisiYok")}</Text>
          )}
        </Section>
      </View>
      <View style={[s.stack, wide && (field.length ? s.half : s.aside)]}>
        <Section title={`${t("seans.detay.alanGrafigi")}${field.length ? " (mT)" : ""}`} testID="seans-alan-bolumu">
          {field.length ? (
            <>
              {/* Y306 (madde 6): kabin sensörü kanalı "Bobin 6" değil "Kabin sensörü (MLX)" (eski kayıtlar da — yalnız gösterim). */}
              <SessionMeasureChart
                series={field}
                title={t("seans.detay.alanGrafigi")}
                unit="mT"
                digits={2}
                nameOf={(no) => (kabinSensoruKanaliMi(no) ? t("kontrol.kabinSensoru.baslik") : coil(no))}
                testID="seans-alan-grafigi"
              />
              <Text style={s.hint} testID="seans-alan-notu">{t("seans.detay.alanGrafigiNotu")}</Text>
            </>
          ) : (
            <Text style={s.text}>{t("seans.detay.alanVerisiYok")}</Text>
          )}
        </Section>
        {children}
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    body: { gap: d.space.xl },
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
    text: { color: colors.textSecondary, fontSize: d.type.body },
    hint: { color: colors.textSecondary, fontSize: d.type.small },
    fields: { flexDirection: "row", flexWrap: "wrap", columnGap: d.space.xl, rowGap: d.space.md },
    field: { maxWidth: "100%", gap: 2 },
    label: { color: colors.textSecondary, fontSize: d.type.small },
    values: { flexShrink: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", columnGap: d.space.xs, marginLeft: "auto" },
    value: { flexShrink: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600", fontVariant: ["tabular-nums"] },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: d.space.xl },
    stack: { gap: d.space.xl },
    main: { flex: 5, minWidth: 0 },
    aside: { flex: 3, minWidth: 0 },
    half: { flex: 1, minWidth: 0 },
  });
