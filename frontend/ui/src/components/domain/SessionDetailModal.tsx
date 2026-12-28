// Author: mertaygn, cglrgrkn
/**
 * SessionDetailModal — Geçmiş seans BOBİN-DETAYI görünümü (Aşama-3).
 * ==================================================================================
 * Geçmiş ekranında bir seansa dokununca açılır. Backend'den
 * GET /api/history/{session_id}/details çekerek:
 *   - Seans özeti (tarih, saat, süre, mod, hasta, operatör, durum)
 *   - BOBİN-ÇALIŞMALARI tablosu (hangi bobin, parametre, saat, süre, sıcaklık özeti)
 *   - Bobin-başına SICAKLIK grafiği (sensor_samples → coil_id'ye göre çizgi)
 * gösterir.
 *
 * NOT (D6.24 · B-6.11): 7 bobinin HEPSİ STM'den sürülür; sıcaklık / alan yalnız SENSÖR TAKILI bobinden gelir
 * (firmware `pemf_sensor.h` `PEMF_SENSOR_BOBIN_IDLERI` — bugün bobin 6). Bobin 1-5'in akım (ACS712) satırı Y154 gereği
 * hiçbir kayda yazılmaz ve burada gösterilmez. Ölçülmeyen değer boş (—) — tablo altı notu bunu söyler (`seans.detay.stmNotu`).
 * Eski "STM bobinleri (1-5) sensör içermez" notu bayattı: bobin 6'nın ölçülmüş sıcaklığını gösteren seansta da çıkıyordu.
 */
import { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import Svg, { Line, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { colors, spacing, typography, rs, layoutMax, touch } from "@/theme/tokens";
import { apiGet } from "@/services/apiClient";
// UX-026 · INC-D-2: mT dile göre ondalık — TEK kaynak `utils/yogunlukGosterimi` (reçete yuvarlanmaz, INC-D-12).
import { kayitYogunlugu, olculenAlanOrt } from "@/utils/yogunlukGosterimi";
import { GenisletilebilirMetin } from "@/components/ui/GenisletilebilirMetin";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { hedefEtiketi, modEtiketi, nedenliDurum, surusAmaciEtiketi } from "@/utils/seansDegerEtiketi";
import { bobinAyarOzeti, type BobinAyarAraligi } from "@/utils/bobinAyarAraligi";
import { kisaSeansSaniyesi } from "@/utils/seansSuresi";
import { baslatmaTuruOku } from "@/types/domain";
import { downloadFileWithAuth } from "@/services/dosyaIndir";
import { serviceConfig } from "@/services/config";
import { etkinBicimYereli, ondalikMetni } from "@/i18n/dil";
import { tarihMetni } from "@/utils/tarihBicimi";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { eksenAdimlari } from "@/utils/eksenAdimlari";
import { kabinSensoruKanaliMi } from "@/utils/kabinSensoru";
import { KonumDilimleriBolumu } from "@/components/domain/KonumDilimleriBolumu";
import type { KonumDilimi, SensorKonumuKaydi } from "@/services/sensorKonumu";

// Grafik/tablo renkleriyle BİREBİR aynı kategorik palet (RealtimeChart COIL_COLORS).
const COIL_COLORS = [
  "#EF4444", "#3B82F6", "#22C55E", "#F97316",
  "#A855F7", "#06B6D4", "#EC4899", "#EAB308",
];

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
  // "Emergency_stopped" görünüyordu. Kapı: backend/server/tests/test_seans_durum_etiketi.py (modal haritası = Python `DURUM_ETIKETLERI`).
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

// ─── Backend sözleşmesi tipleri ───────────────────────────────────────────────
interface SessionInfo {
  id?: string | number;
  session_date?: string;
  start_time?: string;
  end_time?: string;
  duration_minutes?: number;
  /** BG60: AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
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

interface CoilRunSummary {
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

interface CoilRun {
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

// ─── Yardımcılar ──────────────────────────────────────────────────────────────
function fmtClock(epoch?: number): string {
  if (!epoch || !Number.isFinite(epoch)) return "—";
  try {
    return new Date(epoch * 1000).toLocaleTimeString(etkinBicimYereli(), { // Y295: biçim etkin dilde
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    /* istanbul ignore next -- SAVUNMA: toLocaleTimeString geçerli seçeneklerle fırlatmaz (geçersiz tarih Invalid Date döner) */
    return "—";
  }
}

function fmtDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "—";
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m > 0) return i18n.t("seans.detay.sureDkSn", { m, s });
  return i18n.t("seans.detay.sureSn", { s });
}

function fmtNum(v?: number, digits = 1): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return "—";
  return ondalikMetni(v, digits); // UX-026 + Y306: aynı satırdaki mT ile tutarlı — TR "30,5" · EN "30.5"
}

/**
 * ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "seans detayında donanım eps kalmış ve bobin 8 de görünüyor
 * ama aslında çalışmıyor, 7 bobinli sistem."
 *
 * Kaynak düzeltildi: ESP alt sistemi kapalıyken artık bobin 8 için koşu kaydı YAZILMIYOR
 * (bkz. api_server `/session/start` "HAYALET BOBİN KAYDI" notu). Ama ESKİ KAYITLAR DURUYOR ve
 * DURMALI: tedavi geçmişi tıbbi bir kayıttır, geriye dönük silinmez/gizlenmez.
 *
 * ⚠️ GİZLEMEK YERİNE ETİKETLEMEK: o satırları saklasaydık geçmiş sessizce değişirdi ("dün 8
 * satır vardı, bugün 7") ve hangi seansların şüpheli olduğu bir daha bilinemezdi. "ESP (sökülü)"
 * etiketi hem kaydı korur hem operatöre o bobinin artık sistemde olmadığını söyler.
 */
function hwLabel(hw?: string): string {
  const t = (hw || "").toLowerCase();
  if (t === "stm") return "STM";
  if (t === "esp") return i18n.t("seans.detay.espSokulu");
  return hw ? hw.toUpperCase() : "—";
}

/** Bu satır, sistemden çıkarılmış ESP donanımına mı ait? */
function sokuluDonanim(hw?: string): boolean {
  return (hw || "").toLowerCase() === "esp";
}

/**
 * [S6 adım 6 / ilkel-18] TABLO HÜCRESİ sözleşmesi: tek satır + sistem yazı ölçeği 1,1 tavanı.
 * Sabit sütun genişliklerinde ölçek 1,3'te "Başlangıç"/"12:04:31" iki satıra bölünüp başlık ile
 * hücre hizası kayıyordu (yanlış sütunda okuma riski). Yatay kaydırma zaten var.
 */
const HUCRE = { numberOfLines: 1 as const, maxFontSizeMultiplier: 1.1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 };
/**
 * BG28: sütunların toplamı pencerenin iç genişliğini (900 − kenar − dikey kaydırma çubuğu) AŞMAZ — aşınca bilgisayarda son sütunlar
 * kesiliyordu ("Dona…"). Her sütun kendi başlığının ve en uzun değerinin genişliğindedir (tarayıcıda ölçülen px, 12 px yazıda) ve YAZIYLA
 * birlikte büyür: `rs()` yazıdan ayrı ölçeklendiği için telefonda "Başlangıç" ve "Bobin 1" kesiliyordu. Dar ekranda tablo yatay kayar.
 */
const column = (textPx: number): number => Math.ceil((textPx * typography.small) / 12) + 2 * spacing.sm;
const COLUMN = {
  coil: column(46) + rs(8) + spacing.sm, // renk noktası + boşluk + ad
  time: column(60), duration: column(74), frequency: column(65), duty: column(34), field: column(94), hardware: column(60), temperature: column(55),
};
/** INC-D-9: mT başlıkları ("Alan şiddeti (kayıt)" / "Alan (ölçülen)") geniş sütunda ve gerekirse İKİ satırda — "(kayıt)" / "(ölçülen)" ayrımı
 * (D1.89: reçete cihaza GİTMEZ, ölçülen ölçülür) kesilmez; eskiden rs(78) tek satırda ikisi de "Alan…" diye başlıyordu. */
const HUCRE_MT = { ...HUCRE, numberOfLines: 2 as const };

export function SessionDetailModal({
  visible,
  sessionId,
  onClose,
  adsizAd,
  bildir,
}: {
  visible: boolean;
  sessionId: string | number | null;
  onClose: () => void;
  /** YS2 b (B6): indirme sonucunu operatöre söyleyen bildirim (üst ekranın `showToast`'u); verilmezse sessiz. */
  bildir?: (m: string, t?: "success" | "error" | "info") => void;
  /** ODD B-4: adı olmayan kaydın gösterim adı (araştırmada "Sahipsiz örnek"); verilmezse "Bilinmeyen Hasta". */
  adsizAd?: string;
}) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<SessionDetails | null>(null);
  // Y308: konum girişi eklenince / silinince detay yeniden yüklenir (dilimler backend'de hesaplanır).
  const [surum, setSurum] = useState(0);
  // INC-D-68 (Y221): telefonda bu pencere kabuğun ACİL DURDUR'unu örter → sürüşte / belirsizlikte çizilmez, açıksa kapanır.
  const acik = useSurusteKapananPencere(visible, onClose);

  useEffect(() => {
    if (!visible || sessionId === null || sessionId === undefined) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setDetails(null);
      const data = await apiGet<SessionDetails | null>(
        `/history/${sessionId}/details`,
        null
      );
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

  // ORTA fix (yanlış-hasta flash): sessionId değişince effect setDetails(null)'ı fetch ÖNCESİ değil
  // render-SONRASI yaptığından, bir render ESKİ seansın (başka hastanın) adı/notunu çizebiliyordu.
  // Yalnız yüklenen detay GÜNCEL sessionId'ye aitse göster (session.id eşleşmesi); stale ise null →
  // render yükleniyor/boş gösterir, başka hastanın PII'si SIZMAZ.
  const rawSession = details?.session ?? null;
  const isCurrent = rawSession != null && String(rawSession.id) === String(sessionId);
  const session = isCurrent ? rawSession : null;
  const coilRuns = isCurrent ? (details?.coil_runs ?? []) : [];
  const sensorSamples = isCurrent ? (details?.sensor_samples ?? []) : [];
  // YS2 b (B6, YG0 25-11): seansın bobin + kabin sensörü konum dilimleri tablosu (Y308) — geçmişteki tek CSV düğmesi seans başına
  // tek özet satırı yazıyordu, dilimler yalnız API'den alınabiliyordu. Masaüstünde backend diske yazar, telefonda paylaşım açılır.
  const csvIndir = (s: SessionInfo) =>
    downloadFileWithAuth(`${serviceConfig.apiBaseUrl}/history/${s.id}/coil_runs.csv`, `PEMF_Session_${s.id}_Coils.csv`, bildir);

  return (
    <Modal visible={acik} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* Başlık + Kapat */}
          <View style={styles.headerRow}>
            {/* SHP-14 i-başlık (R243 D:G5b-4b): 360 px'te "Seans…" kesiliyordu — başlık küçülmez, satır sarar (düğmeler alta iner). */}
            <Text style={styles.title} numberOfLines={2}>
              {t("seans.detay.baslik")}
            </Text>
            {session ? (
              <TouchableOpacity
                style={styles.csvBtn}
                onPress={() => csvIndir(session)}
                accessibilityRole="button"
                accessibilityLabel={t("seans.detay.csvEtiketi")}
                testID="seans-detay-csv"
              >
                <Text style={styles.csvBtnText} numberOfLines={1}>{t("seans.detay.csv")}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel={t("ortak.kapat")}>
              <Text style={styles.closeBtnText}>{t("ortak.kapat")}</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.mutedText}>{t("seans.detay.yukleniyor")}</Text>
            </View>
          ) : details === null ? (
            <View style={styles.centerBox}>
              <Text style={styles.mutedText}>{t("seans.detay.yuklenemedi")}</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.scrollBody}>
              <SummarySection session={session} adsizAd={adsizAd} />
              <CoilRunsSection coilRuns={coilRuns} />
              <TemperatureSection samples={sensorSamples} />
              <MagneticFieldSection samples={sensorSamples} />
              <KonumDilimleriBolumu
                seansId={sessionId as string | number}
                baslangicEpoch={session?.started_epoch ?? null}
                konumlar={isCurrent ? (details?.sensor_konumlari ?? []) : []}
                dilimler={isCurrent ? (details?.konum_dilimleri ?? []) : []}
                alanVar={sensorSamples.some(
                  (s) => kabinSensoruKanaliMi(s.coil_id) && s.magnetic_field_mt != null && Number.isFinite(s.magnetic_field_mt),
                )}
                onDegisti={() => setSurum((n) => n + 1)}
              />
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─── Seans özeti ──────────────────────────────────────────────────────────────
function SummarySection({ session, adsizAd }: { session: SessionInfo | null; adsizAd?: string }) {
  const { t } = useTranslation();
  if (!session) {
    return <Text style={styles.mutedText}>{t("seans.detay.bilgiYok")}</Text>;
  }
  const timeRange =
    session.start_time || session.end_time
      ? `${session.start_time || "—"} – ${session.end_time || "—"}`
      : "—";
  const baslatmaTuru = baslatmaTuruOku(session.baslatma_turu);
  const kisaSn = kisaSeansSaniyesi(session);
  return (
    <View style={styles.section}>
      <Text style={styles.patientName}>{session.patient_name || adsizAd || t("seans.gecmis.bilinmeyenHasta")}</Text>
      <View style={styles.summaryGrid}>
        {/* SHP-14 i + UX-077: tarih listeyle AYNI biçimde (TR 21.12.2026 · EN 21/12/2026); ham "2026-12-21" yazılmaz. */}
        <SummaryItem label={t("seans.detay.tarih")} value={tarihMetni(session.session_date)} testID="seans-ozet-tarih" />
        <SummaryItem label={t("seans.detay.saat")} value={timeRange} />
        <SummaryItem
          label={t("kontrol.sinir.sure")}
          value={
            // İstem 110 R1: < 1 dk biten seans "—" değil SANİYE (kayıt dakikayı aşağı yuvarlar) — `kisaSeansSaniyesi`.
            kisaSn !== null
              ? t("seans.detay.sureSn", { s: kisaSn })
              : session.duration_minutes ? t("ai.pro.onay.sureDk", { duration_minutes: session.duration_minutes }) : "—"
          }
        />
        <SummaryItem label={t("seans.detay.mod")} value={modEtiketi(t, session.treatment_mode || "") || "—"} />
        <SummaryItem label={t("ai.pro.adim.hedef")} value={hedefEtiketi(t, session.target_condition || "") || "—"} />
        <SummaryItem label={t("seans.detay.operator")} value={session.operator_name || "—"} />
        <SummaryItem label={t("seans.detay.durum")} value={statusEtiketi(session.session_status, session.durdurma_nedeni, session.kapanis_nedeni)} />
        {/* KA KP13 (istem 112): AI Pro seansının sürüş amacı (onay penceresindeki ad); eski / AI Pro dışı kayıtta satır yok. */}
        {surusAmaciEtiketi(t, session.odak_amac) ? (
          <SummaryItem label={t("seans.detay.surusAmaci")} value={surusAmaciEtiketi(t, session.odak_amac)} />
        ) : null}
        {/* KT1b (Y402 · KT1 S-KT.1): seans hangi Başlat'la başladı + bobin başına ayar aralıkları (PDF ile aynı kaynak). */}
        {baslatmaTuru ? (
          <SummaryItem
            label={t("seans.detay.baslatma")}
            value={baslatmaTuru === "toplu" ? t("seans.detay.baslatmaToplu") : t("seans.detay.baslatmaBobin")}
          />
        ) : null}
        {session.bobin_ayar_araligi ? (
          <SummaryItem label={t("seans.detay.bobinAyari")} value={bobinAyarOzeti(t, session.bobin_ayar_araligi)} />
        ) : null}
      </View>
      {/* Y207 (S-D5.3): kanıtı 3 açılış boyunca okunamayan seans "süre bilinmiyor" kapanır — süre / doz uydurulmadığı söylenir. */}
      {(session.session_status || "").toLowerCase() === "aborted_duration_unknown" ? (
        <Text style={[styles.hwNote, styles.hwNoteUyari]} testID="seans-sure-bilinmiyor-notu">
          {t("seans.detay.sureBilinmiyorNotu")}
        </Text>
      ) : null}
      {session.patient_notes ? (
        <View style={styles.notesBox}>
          <Text style={styles.itemLabel}>{t("hasta.gozlem.notlar")}</Text>
          <Text style={styles.notesText}>{session.patient_notes}</Text>
        </View>
      ) : null}
    </View>
  );
}

function SummaryItem({ label, value, testID = "seans-ozet-deger" }: { label: string; value: string; testID?: string }) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.itemLabel}>{label}</Text>
      {/* ⚠️ Sahip 2026-09-12: "ai analiz detaylarında yine üç nokta sorunu ve devamını
          göremeyiş ... başka yerde de dolduğunda üç noktayla kesilebilir."
          Seans özet değerleri (hedef durum, operatör adı, mod) iki satıra sığmayabilir ve
          kesilen kısım tam da ayırt edici olan kısımdır. Dokunuşla açılır. */}
      <GenisletilebilirMetin style={styles.itemValue} satir={2} testID={testID}>
        {value}
      </GenisletilebilirMetin>
    </View>
  );
}

// ─── Bobin çalışmaları tablosu ────────────────────────────────────────────────
function CoilRunsSection({ coilRuns }: { coilRuns: CoilRun[] }) {
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t("seans.detay.bobinCalismalari")}</Text>
      {coilRuns.length === 0 ? (
        <Text style={styles.mutedText}>{t("seans.detay.bobinKaydiYok")}</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            {/* Tablo başlığı */}
            <View style={[styles.tableRow, styles.tableHeaderRow]}>
              <Text style={[styles.th, styles.colCoil]} {...HUCRE}>{t("ai.pro.tablo.bobin")}</Text>
              <Text style={[styles.th, styles.colTime]} {...HUCRE}>{t("seans.detay.baslangic")}</Text>
              <Text style={[styles.th, styles.colDur]} {...HUCRE}>{t("kontrol.sinir.sure")}</Text>
              <Text style={[styles.th, styles.colFreq]} {...HUCRE}>{t("kontrol.bobin.frekans")}</Text>
              <Text style={[styles.th, styles.colDuty]} {...HUCRE}>{t("kontrol.bobin.duty")}</Text>
              {/* D1.89 · B-6.27: reçete (kayıt) ile koşunun ÖLÇÜLEN alan ortalaması (summary.field_avg) AYRI sütun. */}
              <Text style={[styles.th, styles.colMt]} {...HUCRE_MT}>{t("seans.detay.siddetKayit")}</Text>
              <Text style={[styles.th, styles.colMt]} {...HUCRE_MT}>{t("seans.detay.alanOlculen")}</Text>
              <Text style={[styles.th, styles.colHw]} {...HUCRE}>{t("ana.donanim")}</Text>
              <Text style={[styles.th, styles.colTemp]} {...HUCRE}>{t("seans.detay.ortC")}</Text>
              <Text style={[styles.th, styles.colTemp]} {...HUCRE}>{t("seans.detay.maksC")}</Text>
            </View>
            {coilRuns.map((run, idx) => {
              const coilId = run.coil_id ?? 0;
              const color = COIL_COLORS[(coilId - 1) % COIL_COLORS.length] || colors.textMuted;
              const summary = run.summary ?? null;
              return (
                <View
                  key={`${coilId}-${run.started_epoch ?? idx}`}
                  style={[
                    styles.tableRow,
                    idx % 2 === 1 && styles.tableRowAlt,
                    sokuluDonanim(run.hw_type) && styles.tableRowSokulu,
                  ]}
                  testID={`seans-bobin-satiri-${coilId}`}
                >
                  <View style={[styles.colCoil, styles.coilCell]}>
                    <View style={[styles.coilDot, { backgroundColor: color }]} />
                    <Text style={[styles.td, styles.coilName, { color }]} {...HUCRE}>
                      {t("seans.detay.bobinNo", { no: coilId || "—" })}
                    </Text>
                  </View>
                  <Text style={[styles.td, styles.colTime]} {...HUCRE}>{fmtClock(run.started_epoch)}</Text>
                  <Text style={[styles.td, styles.colDur]} {...HUCRE}>{fmtDuration(run.duration_seconds)}</Text>
                  <Text style={[styles.td, styles.colFreq]} {...HUCRE}>
                    {run.frequency_hz != null ? `${run.frequency_hz} Hz` : "—"}
                  </Text>
                  <Text style={[styles.td, styles.colDuty]} {...HUCRE}>
                    {/* Y306 (OTB [SAHİBE] 3): yüzde işaretinin yeri dile göre — TR "%50", EN "50%" (katalog `ai.ortak.yuzde`). */}
                    {run.duty_percent != null ? t("ai.ortak.yuzde", { deger: run.duty_percent }) : "—"}
                  </Text>
                  <Text style={[styles.td, styles.colMt]} {...HUCRE}>
                    {kayitYogunlugu(run.intensity_mt)}
                  </Text>
                  <Text style={[styles.td, styles.colMt]} {...HUCRE} testID={`seans-bobin-olculen-alan-${coilId}`}>
                    {/* CH3 · Y152: ÷5 düzeltilmiş değer " *" ile işaretli (TEK dizge); not tablonun altında (backend metni).
                        Y306 (madde 6): kabin sensörü kanalının alanı BOBİNİN değil → bu satırda "—", değer aşağıdaki AYRI kabin satırında. */}
                    {kabinSensoruKanaliMi(coilId) ? "—" : `${olculenAlanOrt(summary?.field_avg)}${summary?.alan_notu ? " *" : ""}`}
                  </Text>
                  <Text style={[styles.td, styles.colHw]} {...HUCRE}>{hwLabel(run.hw_type)}</Text>
                  <Text style={[styles.td, styles.colTemp]} {...HUCRE}>
                    {summary ? `${fmtNum(summary.temp_avg)}` : "—"}
                  </Text>
                  <Text style={[styles.td, styles.colTemp]} {...HUCRE}>
                    {summary ? `${fmtNum(summary.temp_max)}` : "—"}
                  </Text>
                </View>
              );
            })}
            <KabinSensoruSatiri coilRuns={coilRuns} />
          </View>
        </ScrollView>
      )}
      <Text style={styles.hwNote}>
        {t("seans.detay.stmNotu")}
      </Text>
      {kabinOrtalamasi(coilRuns) ? (
        <Text style={styles.hwNote} testID="seans-kabin-sensoru-notu">
          {`${t("kontrol.kabinSensoru.baslik")}: ${t("kontrol.kabinSensoru.aciklama")}`}
        </Text>
      ) : null}
      {/* ⚠️ Uyarı YALNIZ gerçekten sökülü-donanım satırı olan eski seanslarda çıkar — her
          seansın altına kalıcı bir uyarı koymak, operatörün uyarıları okumayı bırakmasına
          yol açardı (alarm yorgunluğu). */}
      {/* CH3 · Y152: eski firmware'in ~5× ölçtüğü alan ÷5 düzeltildiyse NEDEN ve KAPSAM söylenir (yalnız o seanslarda). */}
      {coilRuns.find((r) => r.summary?.alan_notu)?.summary?.alan_notu ? (
        <Text style={[styles.hwNote, styles.hwNoteUyari]} testID="seans-alan-duzeltme-notu">
          {t("seans.detay.alanDuzeltmeNotu", { alan_notu: coilRuns.find((r) => r.summary?.alan_notu)?.summary?.alan_notu })}
        </Text>
      ) : null}
      {coilRuns.some((r) => sokuluDonanim(r.hw_type)) ? (
        <Text style={[styles.hwNote, styles.hwNoteUyari]} testID="seans-sokulu-uyarisi">
          {t("seans.detay.sokuluUyari")}
        </Text>
      ) : null}
    </View>
  );
}

// ─── Sıcaklık grafiği ─────────────────────────────────────────────────────────
function TemperatureSection({ samples }: { samples: SensorSample[] }) {
  const { t } = useTranslation();
  // coil_id'ye göre grupla; her bobin için { ts, temp } noktaları (sample_ts ASC varsayımı).
  const byCoil = new Map<number, { ts: number; temp: number }[]>();
  let minTs = Infinity;
  for (const s of samples) {
    const coilId = s.coil_id;
    const ts = s.sample_ts;
    const temp = s.temperature_c;
    if (
      coilId === undefined ||
      ts === undefined ||
      !Number.isFinite(ts) ||
      temp === undefined ||
      !Number.isFinite(temp)
    ) {
      continue;
    }
    if (ts < minTs) minTs = ts;
    const arr = byCoil.get(coilId) ?? [];
    arr.push({ ts, temp });
    byCoil.set(coilId, arr);
  }

  const coilIds = Array.from(byCoil.keys()).sort((a, b) => a - b);
  const hasData = coilIds.some((id) => (byCoil.get(id)?.length ?? 0) >= 1);

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t("seans.detay.sicaklikGrafigi")}</Text>
      {!hasData ? (
        <Text style={styles.mutedText}>
          {t("seans.detay.sensorVerisiYok")}
        </Text>
      ) : (
        <>
          <TempChart byCoil={byCoil} coilIds={coilIds} minTs={minTs} />
          {/* Lejant */}
          <View style={styles.legendRow}>
            {coilIds.map((id) => {
              const color = COIL_COLORS[(id - 1) % COIL_COLORS.length] || colors.textMuted;
              return (
                <View key={id} style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: color }]} />
                  <Text style={styles.legendText}>{t("seans.detay.bobinNo", { no: id })}</Text>
                </View>
              );
            })}
          </View>
        </>
      )}
    </View>
  );
}

// ─── Kabin sensörü (MLX) satırı — Y306 (sahip 19-11, madde 6) ────────────────────────────────────────────────────────────
/** Kabin sensörü kanalının koşularındaki alan ortalaması (süre ağırlıklı) + ÷5 notu; alan ölçülmediyse null. */
function kabinOrtalamasi(coilRuns: CoilRun[]): { ort: number; not: boolean } | null {
  const k = coilRuns.filter((r) => kabinSensoruKanaliMi(r.coil_id) && Number.isFinite(r.summary?.field_avg as number));
  if (!k.length) return null;
  const w = k.map((r) => (Number(r.duration_seconds) > 0 ? Number(r.duration_seconds) : 1));
  const ort = k.reduce((s, r, i) => s + (r.summary?.field_avg as number) * w[i], 0) / w.reduce((a, b) => a + b, 0);
  return { ort, not: k.some((r) => Boolean(r.summary?.alan_notu)) };
}

/** Bobin satırlarından AYRI satır: tek sensör kabinde taşınır — değer bir bobinin değil sensörün bulunduğu noktanın alanıdır. */
function KabinSensoruSatiri({ coilRuns }: { coilRuns: CoilRun[] }) {
  const { t } = useTranslation();
  const k = kabinOrtalamasi(coilRuns);
  if (!k) return null;
  return (
    <View style={[styles.tableRow, styles.kabinSatiri]} testID="seans-kabin-sensoru-satiri">
      <Text style={[styles.td, styles.colCabin, styles.kabinEtiket]} {...HUCRE}>{t("kontrol.kabinSensoru.baslik")}</Text>
      <View style={styles.colFreq} />
      <View style={styles.colDuty} />
      <View style={styles.colMt} />
      <Text style={[styles.td, styles.colMt]} {...HUCRE} testID="seans-kabin-sensoru-alan">
        {`${olculenAlanOrt(k.ort)}${k.not ? " *" : ""}`}
      </Text>
    </View>
  );
}

// ─── Manyetik alan (MLX) grafiği — OTB T-11 (sahip 19-11 "bu yayına girsin") ────────────────────────────────────
/** Seans boyunca kart sensörünün (MLX90393) dakika ortalaması tepe |B| (mT), bobin kanalına göre — sıcaklık grafiğiyle AYNI desen.
 *  Yalnız EKRAN (PDF'te bobin koşusu özeti zaten ortalama alanı taşır). Ölçülmeyen dakika (NULL) çizilmez — 0 diye UYDURULMAZ. */
function MagneticFieldSection({ samples }: { samples: SensorSample[] }) {
  const { t } = useTranslation();
  const byCoil = new Map<number, { ts: number; temp: number }[]>();
  let minTs = Infinity;
  for (const s of samples) {
    const { coil_id: coilId, sample_ts: ts, magnetic_field_mt: b } = s;
    if (coilId === undefined || ts === undefined || !Number.isFinite(ts) || b === undefined || b === null || !Number.isFinite(b)) {
      continue;
    }
    if (ts < minTs) minTs = ts;
    const arr = byCoil.get(Number(coilId)) ?? [];
    arr.push({ ts, temp: b });
    byCoil.set(Number(coilId), arr);
  }
  const coilIds = Array.from(byCoil.keys()).sort((a, b) => a - b);
  const hasData = coilIds.length > 0;
  return (
    <View style={styles.section} testID="seans-alan-bolumu">
      <Text style={styles.sectionTitle}>{t("seans.detay.alanGrafigi")}</Text>
      {!hasData ? (
        <Text style={styles.mutedText}>{t("seans.detay.alanVerisiYok")}</Text>
      ) : (
        <>
          <TempChart byCoil={byCoil} coilIds={coilIds} minTs={minTs} birim="mT" ondalik={2} testID="seans-alan-grafigi" eksenRengi="#38bdf8" />
          <View style={styles.legendRow}>
            {coilIds.map((id) => {
              const color = COIL_COLORS[(id - 1) % COIL_COLORS.length] || colors.textMuted;
              return (
                <View key={id} style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: color }]} />
                  <Text style={styles.legendText}>
                    {/* Y306 (madde 6): kabin sensörü kanalı "Bobin 6" değil "Kabin sensörü (MLX)" (eski kayıtlar da — yalnız gösterim). */}
                    {kabinSensoruKanaliMi(id) ? t("kontrol.kabinSensoru.baslik") : t("seans.detay.bobinNo", { no: id })}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.mutedText} testID="seans-alan-notu">{t("seans.detay.alanGrafigiNotu")}</Text>
        </>
      )}
    </View>
  );
}

/** Ölçüm grafiği (sıcaklık °C; OTB T-11: manyetik alan mT) — `birim` / `ondalik` / `testID` / `eksenRengi` verilmezse sıcaklık AYNEN. */
function TempChart({
  byCoil,
  coilIds,
  minTs,
  birim = "°C",
  ondalik = 1,
  testID = "seans-sicaklik-grafigi",
  eksenRengi = "#fb923c",
}: {
  byCoil: Map<number, { ts: number; temp: number }[]>;
  coilIds: number[];
  minTs: number;
  birim?: string;
  ondalik?: number;
  testID?: string;
  eksenRengi?: string;
}) {
  const { t } = useTranslation();
  /**
   * [S7 adım 1 / ekranC-3] GENİŞLİK ÖLÇÜLÜR, sabit DEĞİL.
   * Eski kod `viewBox="0 0 720 260"` ile çiziyor ve SVG'yi `width="100%"` ile geriyordu: 360 px'lik
   * telefonda tüm grafik 0,5 ölçekle küçülüyor, eksen yazıları 11 px yerine 5-6 px'e düşüp
   * okunmaz oluyordu. Artık viewBox = ölçülen px (1:1) → yazı boyutu gerçek px.
   */
  const [olculenW, setOlculenW] = useState(0);
  const width = olculenW;
  const height = rs(240);
  const dar = width < 420;
  const PAD = { top: 20, right: dar ? 12 : 20, bottom: 36, left: dar ? 36 : 48 };
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = Math.max(0, height - PAD.top - PAD.bottom);

  // Aralıkları topla (x = göreli dakika, y = °C).
  let tMin = Infinity;
  let tMax = -Infinity;
  let xMaxMin = 0; // en büyük göreli dakika
  for (const id of coilIds) {
    const pts = byCoil.get(id) ?? [];
    for (const p of pts) {
      if (p.temp < tMin) tMin = p.temp;
      if (p.temp > tMax) tMax = p.temp;
      const relMin = (p.ts - minTs) / 60;
      if (relMin > xMaxMin) xMaxMin = relMin;
    }
  }
  /* istanbul ignore if -- ULASILAMAZ: grafik yalnız en az bir sonlu sıcaklık örneği varken çizilir (hasData) */
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) {
    tMin = 0;
    tMax = 1;
  }
  if (tMin === tMax) {
    tMin -= 1;
    tMax += 1;
  }
  // Y306 (tezgâh denemesi 4a): eksenler DÜZGÜN adımla (1 / 2 / 5 × 10^k) — etiketler yinelenmez, dakikalar düzenli; ondalık dile göre.
  const ey = eksenAdimlari(tMin, tMax, 4, ondalik);
  const ex = eksenAdimlari(0, xMaxMin || 1, 5);
  const tRange = ey.max - ey.min;
  const xRange = ex.max;

  const xAt = (relMin: number) => PAD.left + (relMin / xRange) * plotW;
  const yAt = (temp: number) => PAD.top + plotH - ((temp - ey.min) / tRange) * plotH;

  return (
    <View
      style={styles.chartWrap}
      testID={testID}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        setOlculenW((eski) => (Math.abs(w - eski) < 1 ? eski : w));
      }}
    >
      {width <= 0 ? null : (
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Rect x={0} y={0} width={width} height={height} fill="#0a0f1e" />
        {/* Yatay grid + °C ekseni (Y306: düzgün adımların değerlerinde) */}
        {ey.degerler.map((val, i) => {
          const y = yAt(val);
          return (
            <Line
              key={`h${i}`}
              x1={PAD.left}
              y1={y}
              x2={PAD.left + plotW}
              y2={y}
              stroke="#1e293b"
              strokeWidth={1}
            />
          );
        })}
        {ey.degerler.map((val, i) => {
          const y = yAt(val);
          return (
            <SvgText
              key={`yl${i}`}
              x={PAD.left - 6}
              y={y + 4}
              fill={eksenRengi}
              fontSize={11}
              textAnchor="end"
            >
              {ondalikMetni(val, ey.basamak)}
            </SvgText>
          );
        })}
        <SvgText x={PAD.left - 6} y={PAD.top - 6} fill={eksenRengi} fontSize={11} textAnchor="end">
          {birim}
        </SvgText>
        {/* X ekseni etiketleri (dakika) */}
        {ex.degerler.map((relMin, i) => {
          const x = xAt(relMin);
          return (
            <SvgText
              key={`xl${i}`}
              x={x}
              y={PAD.top + plotH + 18}
              fill="#64748b"
              fontSize={10}
              textAnchor="middle"
            >
              {ondalikMetni(relMin, ex.basamak)}
            </SvgText>
          );
        })}
        <SvgText
          x={PAD.left + plotW / 2}
          y={height - 4}
          fill="#64748b"
          fontSize={10}
          textAnchor="middle"
        >
          {t("seans.detay.dakika")}
        </SvgText>
        {/* Çizgiler */}
        {coilIds.map((id) => {
          const pts = byCoil.get(id) ?? [];
          if (pts.length === 0) return null;
          const color = COIL_COLORS[(id - 1) % COIL_COLORS.length] || colors.textMuted;
          if (pts.length === 1) {
            const p = pts[0];
            return (
              <Rect
                key={id}
                x={xAt((p.ts - minTs) / 60) - 2}
                y={yAt(p.temp) - 2}
                width={4}
                height={4}
                fill={color}
              />
            );
          }
          const str = pts
            .map((p) => `${xAt((p.ts - minTs) / 60)},${yAt(p.temp)}`)
            .join(" ");
          return <Polyline key={id} points={str} fill="none" stroke={color} strokeWidth={1.5} />;
        })}
        <Rect
          x={PAD.left}
          y={PAD.top}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="#334155"
          strokeWidth={1}
        />
      </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Y306 (madde 6): kabin sensörü satırı bobin satırlarından AYRI görünür
  kabinSatiri: { borderTopWidth: 1, borderTopColor: colors.border },
  kabinEtiket: { color: colors.cyan, fontWeight: "700" },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
  card: {
    backgroundColor: "#0f172a",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#1e3a5f",
    width: "100%",
    maxWidth: layoutMax.modal,
    maxHeight: "92%",
    padding: spacing.lg,
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  // SHP-14 i-başlık: `flex: 1` (taban 0) başlığı düğmeler yanında sıfıra sıkıştırıyordu → içerik genişliğinde, küçülmez; büyüyebilir.
  title: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800", flexGrow: 1, flexShrink: 0, maxWidth: "100%" },
  closeBtn: {
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
  },
  closeBtnText: { color: colors.primary, fontWeight: "bold", fontSize: typography.small },
  // YS2 b (B6): "Bu seansın CSV'si" — Kapat ile aynı ölçü, dolu (birincil eylem değil, ama ayırt edilsin).
  csvBtn: {
    borderWidth: 1,
    // INC-D-16 (UX-075): beyaz 12 px yazı #4F8CFF üstünde 3,2 : 1 idi → koyu birincil (≥ 5,4 : 1)
    borderColor: colors.primaryStrong,
    backgroundColor: colors.primaryStrong,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    flexShrink: 1,
    minHeight: touch.min,
    justifyContent: "center",
  },
  csvBtnText: { color: colors.white, fontWeight: "bold", fontSize: typography.small },
  centerBox: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.xxl },
  mutedText: { color: colors.textMuted, fontSize: typography.body },
  scrollBody: { gap: spacing.lg, paddingBottom: spacing.md },

  section: { gap: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: typography.body, fontWeight: "800" },
  patientName: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },

  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  summaryItem: {
    backgroundColor: colors.bgAlt,
    borderRadius: 8,
    padding: spacing.md,
    minWidth: rs(120),
    flexGrow: 1,
    flexBasis: rs(120),
  },
  itemLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  itemValue: { color: colors.text, fontSize: typography.body, fontWeight: "700", marginTop: spacing.xs },

  notesBox: {
    backgroundColor: colors.bgAlt,
    borderRadius: 8,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  notesText: { color: colors.text, fontSize: typography.small, marginTop: spacing.xs, fontStyle: "italic" },

  // Tablo
  tableRow: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.sm },
  tableHeaderRow: {
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgAlt,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  tableRowAlt: { backgroundColor: "#131b2e" },
  th: {
    color: colors.textMuted,
    fontSize: typography.small,
    fontWeight: "800",
    paddingHorizontal: spacing.sm,
  },
  td: {
    color: colors.text,
    fontSize: typography.small,
    paddingHorizontal: spacing.sm,
  },
  coilCell: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm },
  coilName: { fontWeight: "700", paddingHorizontal: 0 },
  coilDot: { width: rs(8), height: rs(8), borderRadius: 4 },
  tableRowSokulu: { opacity: 0.55 },
  hwNoteUyari: { color: colors.warning },
  colCoil: { width: COLUMN.coil },
  colTime: { width: COLUMN.time },
  colDur: { width: COLUMN.duration },
  colFreq: { width: COLUMN.frequency },
  colDuty: { width: COLUMN.duty },
  colMt: { width: COLUMN.field }, // INC-D-9: başlık iki satır
  colHw: { width: COLUMN.hardware },
  colTemp: { width: COLUMN.temperature },
  colCabin: { width: COLUMN.coil + COLUMN.time + COLUMN.duration }, // kabin satırında saat ve süre yok: ad üç sütuna yayılır
  hwNote: {
    color: colors.textSubtle,
    fontSize: typography.small,
    fontStyle: "italic",
    marginTop: spacing.xs,
  },

  // Grafik
  chartWrap: { borderRadius: 8, overflow: "hidden", backgroundColor: "#0a0f1e" },
  legendRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, marginTop: spacing.sm },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  legendDot: { width: rs(10), height: rs(10), borderRadius: 5 },
  legendText: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600" },
});
