// Author: mertaygn, cglrgrkn
/**
 * Raporlar (tasarım s. 60, 148, 167): seans sayıları tek şeritte, altında son 7 gün, bobinler ve mod dağılımı. Yalnız "ölçüm yok" yazan
 * kart çizilmez; bilgi tek satırdır. Sayılar profilin kendi seanslarıdır (SG.G1), adları da profilin dilinde ("Toplam seans" / "Toplam deney").
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, useWindowDimensions } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Info, RefreshCw } from "lucide-react-native";
import { CoilReadings } from "@/components/domain/CoilReadings";
import { DailySessionsChart } from "@/components/domain/DailySessionsChart";
import { SessionModeShares } from "@/components/domain/SessionModeShares";
import { Button } from "@/components/ui/Button";
import { List, ListRow, ListSkeleton } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { StatStrip } from "@/components/ui/StatStrip";
import { ValueRow } from "@/components/ui/ValueRow";
import { useLiveData } from "@/context/LiveDataContext";
import { useUserMode, type UserMode } from "@/context/UserModeContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { ondalikMetni } from "@/i18n/lang";
import { apiGet } from "@/services/apiClient";
import { gorunurBobinler, STM_BOBIN_SAYISI, type GorunurlukGirdisi } from "@/services/coilVisibility";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { ANLIK_GUC_GORUNUR, bobinGucuW } from "@/utils/coilPower";
import { akimOlcumuAcik, alanGosterilebilir } from "@/utils/fieldRead";
import { profilSozlugu } from "@/utils/profileTerms";
import { readStatistics, readSummary, runningSessions, type SessionReport } from "@/utils/sessionReport";

/** Etkin profil — sağlayıcı dışında (yalın ekran testi) `null`; kancanın kendisi her çizimde çağrılır. */
function useEtkinProfil(): UserMode {
  try {
    return useUserMode().userMode;
  } catch {
    return null;
  }
}

/**
 * KPI paydası (“x / N”) — ekranın geri kalanıyla AYNI görünürlük kuralından türer.
 *
 * ⚠️ 2026-09-22 saha bulgusu: bu ekran tek başına `gorunurBobinler`i KULLANMIYORDU
 * (Dashboard/Control/SensorMonitor kullanıyor). Backend takılı olmayan ESP slotunu da
 * listelediği için Ana Ekran "7 / 7" derken burası "7 / 8" yazıyordu; liste boşken de
 * sabit `8`e düşülüyordu, oysa ESP söküldükten sonra fiziksel sayı 7.
 *
 * ⚠️ Payda SABİT 7 DEĞİLDİR: ESP slotu ortaya çıkarsa (bağlı **ya da** çalışıyor) yine
 * sayılır — sahip “ileride tekrar hibrit ESP+STM sistemine dönebilirim” dedi.
 * Kapı: `kpiCoilCount.test.tsx` (karşı-kanıt testleri 7'yi sabitlemeyi KIRAR).
 */
export function hesaplaBobinSayisi(ham: readonly GorunurlukGirdisi[]): number {
  return gorunurBobinler(ham).length || STM_BOBIN_SAYISI;
}

/** 2.4.5 #19: 1 dakikadan kısa ortalama saniyeyle; seans var ama sunucu dakikayı aşağı yuvarladıysa "< 1 dk" — "0 dk" seans yapılmamış gibi okunur. */
function averageDuration(t: TFunction, { averageMinutes, total }: SessionReport): { value: string; unit?: string } {
  if (total === 0) return { value: "—" }; // hiç seans yokken "0 dk" ölçülmüş gibi duruyordu
  // Seansın kendi süresi de aşağı keser (`kisaSeansSaniyesi`): tek seansın ortalaması ayrıntıdakinden 1 sn uzun yazmasın. 0,01: sunucunun yuvarlaması.
  const seconds = averageMinutes < 1 ? Math.floor(averageMinutes * 60 + 0.01) : Math.round(averageMinutes * 60);
  if (seconds > 0 && seconds < 60) return { value: String(seconds), unit: t("kontrol.sinir.birimSn") };
  return { value: seconds === 0 && total > 0 ? "< 1" : String(Math.round(averageMinutes)), unit: t("kontrol.sinir.birimDk") };
}

export function KpiDashboardScreen() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { snapshot, sensorHistory, connectionQuality, wsConnected } = useLiveData();
  const { fontScale } = useWindowDimensions();
  const beside = useResponsive().contentWidth >= SIDE_BY_SIDE_MIN;
  const profile = useEtkinProfil();
  const terms = profilSozlugu({ researcher: profile === "researcher" });
  const [report, setReport] = useState<SessionReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [coilsOpen, setCoilsOpen] = useState(false);

  // GEÇ GELEN VERİ: bağlantı gelince, seans başlayıp bitince ve profil değişince yeniden okunur; okunamayan yenileme eldeki sayıyı silmez.
  const sessionRunning = snapshot.activeTreatment?.isActive === true;
  useEffect(() => {
    let current = true;
    const read = async () => {
      const summary = readSummary(await apiGet<unknown>("/kpi/summary", null, { silent: true }));
      if (!current) return;
      const next = summary ?? readStatistics(await apiGet<unknown>("/history/statistics", null, { silent: true }));
      if (!current) return;
      setFailed(next === null); // iki kaynak da okunamadı: 0 yazılmaz
      if (next) setReport(next);
    };
    void read();
    return () => { current = false; };
  }, [wsConnected, sessionRunning, profile, attempt]);

  const stale = connectionQuality !== "live";
  const coils = gorunurBobinler(snapshot.coils ?? []);
  const connected = coils.filter((c) => c.connected);
  const running = coils.filter((c) => c.running);
  const coilCount = hesaplaBobinSayisi(snapshot.coils ?? []);
  const connectedText = `${connected.length} / ${coilCount}`;

  const temperature = hesaplaOrtSicaklik(connected);
  // İNCELEME-2 i6-F-1 (D1.76 · B-1.24 · Y6): ortalama YALNIZ alanı ÖLÇÜLEN çalışan bobinlerden; ölçmeyenin 0.0'ı ortalamayı düşürürdü.
  const fieldCoils = running.filter((c) => !c.alanDogrulanamadi && alanGosterilebilir(c, "magneticMt"));
  const measured = temperature.olcumVar || fieldCoils.length > 0;
  // TD5 · A-64: güç, akım güvenilir olana dek GİZLİ; açılırsa yalnız güvenilir, ölçülmüş akım sayılır.
  const powerW = running
    .filter((c) => !c.akimGuvenilmez && alanGosterilebilir(c, "currentA"))
    .reduce((sum, c) => sum + bobinGucuW(c.currentA), 0);

  const unknown = failed ? "—" : "…";
  const going = report ? runningSessions(report) : 0;
  const ended = report ? report.total - going : 0; // süren seans tamamlanma oranını düşürmez
  const rate = report && ended > 0 ? t("ai.ortak.yuzde", { deger: Math.round((report.completed / ended) * 100) }) : "—";
  const stats = [
    { label: terms.raporToplam, value: report ? String(report.total) : unknown, unit: going > 0 ? t("ana.kpi.suruyor", { n: going }) : undefined },
    { label: t("ana.kpi.tamamlanmaOrani"), value: report ? rate : unknown },
    { label: t("ana.kpi.ortSure"), ...(report ? averageDuration(t, report) : { value: unknown }) },
    { label: t("ana.kpi.durdurulanIptal"), value: report ? String(report.stopped ?? "—") : unknown },
  ];

  // Sayılar gelmeden "seans yok" denmez; seans var ama dağılımı bilinmiyorsa (yedek kaynak) "Veri Yok" yazar.
  const waiting = report
    ? <Text style={s.quiet}>{report.total > 0 ? t("ana.kpi.veriYok") : terms.raporBos}</Text>
    : <ListSkeleton rows={2} label={t("ayarlar.veriTasima.yukleniyor")} />;
  const unread = failed && !report; // okunamadı: nedeni üstteki uyarı söyler, boş panel çizilmez
  const daysPanel = unread ? null : report?.days.length
    ? <DailySessionsChart days={report.days} />
    : <Panel title={t("ana.kpi.sonYediGun")} testID="report-days">{waiting}</Panel>;
  const modesPanel = unread ? null : (
    <Panel title={t("ana.kpi.modDagilimi")} testID="report-modes">
      {report?.modes.length ? <SessionModeShares modes={report.modes} /> : waiting}
    </Panel>
  );

  const readings = (
    <CoilReadings coils={coils} history={sensorHistory} narrow={!beside || fontScale > 1.2} showCurrent={akimOlcumuAcik(snapshot)} stale={stale} />
  );
  const averages = measured || ANLIK_GUC_GORUNUR ? (
    <Panel testID="report-averages">
      <List>
        <ValueRow
          label={temperature.olcumVar ? t("ana.kpi.ortSicaklikBobin", { count: temperature.olcenSayisi }) : t("ana.kpi.ortSicaklik")}
          value={temperature.olcumVar ? `${ondalikMetni(temperature.deger, 1)} °C` : t("ana.kpi.olcumYok")}
        />
        <ValueRow
          label={fieldCoils.length ? t("ana.kpi.ortManyetikBobin", { count: fieldCoils.length }) : t("ana.kpi.ortManyetik")}
          value={fieldCoils.length ? `${ondalikMetni(fieldCoils.reduce((sum, c) => sum + c.magneticMt, 0) / fieldCoils.length, 2)} mT` : t("ana.kpi.olcumYok")}
        />
        {ANLIK_GUC_GORUNUR ? <ValueRow label={t("ana.kpi.anlikGuc")} value={`${ondalikMetni(powerW, 1)} W`} /> : null}
      </List>
    </Panel>
  ) : null;
  const noReading = <Notice text={t("ana.kpi.olcumNotu")} icon={<Info />} testID="report-no-reading" />;

  const notices = (
    <>
      {stale ? <Notice tone="warn" text={t("ana.kpi.bayatUyari")} testID="report-stale" /> : null}
      {failed ? (
        <Notice
          tone="warn"
          text={t("ana.kpi.yuklenemedi")}
          action={<Button variant="secondary" label={t("ortak.tekrarDene")} icon={<RefreshCw />} onPress={() => setAttempt((n) => n + 1)} />}
          testID="report-failed"
        />
      ) : null}
    </>
  );

  if (!beside) {
    return (
      <Page testID="reports">
        {notices}
        <StatStrip items={stats} testID="report-stats" />
        {daysPanel}
        {modesPanel}
        <Panel flush>
          <ListRow
            title={t("ana.kpi.bagliBobin")}
            meta={<Text style={[s.count, stale && s.stale]}>{connectedText}</Text>}
            accessibilityLabel={`${t("ana.kpi.bagliBobin")}: ${connectedText}`}
            {...(coils.length ? { chevron: true, expanded: coilsOpen, onPress: () => setCoilsOpen((o) => !o) } : null)}
            testID="report-connected"
          />
          {coilsOpen ? readings : null}
        </Panel>
        {averages ?? (coilsOpen ? noReading : null)}
      </Page>
    );
  }
  return (
    <Page testID="reports">
      {notices}
      <StatStrip items={[...stats, { label: t("ana.kpi.bagliBobin"), value: connectedText, stale }]} testID="report-stats" />
      <Page side={<>{modesPanel}{averages ?? noReading}</>}>
        {daysPanel}
        {coils.length ? <Panel title={t("ana.kpi.bobinler")} flush>{readings}</Panel> : null}
      </Page>
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    quiet: { color: colors.textSecondary, fontSize: d.type.body },
    count: { color: colors.text, fontSize: d.type.row, fontWeight: "600", fontVariant: ["tabular-nums"] },
    stale: { color: colors.textTertiary },
  });

/**
 * "Ort. Sıcaklık" — ölçüm YAPAN bobinler üzerinden ortalama.
 *
 * ⚠️ DENETİM 2026-08-17. Ortalama `connectedCoils.length`'e bölünüyordu. Ama STM bobinlerinde
 * (1-5) SICAKLIK TELEMETRİSİ YOKTUR: seri protokol yalnız duty/phase/freq/duration döndürür ve
 * backend `objectTemp`i BİLEREK `0.0` bırakır (`api_server` notu: "0.0-yerine-NULL yolu BILEREK
 * secilmedi; asagi-akis (PDF/KPI/grafik) 0.0 bekliyor"). Ölçülen sonuç:
 *     5 STM (ölçüm yok) + 3 ESP @ 50 °C  →  kart 18,8 °C
 *     yalnız-STM kabin                    →  kart  0,0 °C  ("serin" diye okunur)
 * Üç bobin yanık eşiğine (48 °C) dayanmışken kart 18,8 °C diyordu.
 *
 * ⚠️ Bu, TESTLE KİLİTLİ bir dürüstlük değişmezinin ihlaliydi (2026-08-09 Tier-2 sahip kararı,
 * `CoilThermalHonesty.test.tsx`): "'ÖLÇÜLMÜYOR' İLE 'SERİN' AYIRT EDİLEBİLMELİ … ölçüm yokken
 * SAHTE bir sıcaklık değeri gösterilmez". Karar bu ekrana taşınmamıştı.
 *
 * ⚠️ `0` NÖBETÇİSİ: ölçümü olmayan bobin `0` gönderir, dolayısıyla "ölçüm var" ayrımı sıfır-olmayan
 * POZİTİF değerdir. Negatif değer fiziksel olarak anlamsızdır (sensör arızası) ve ölçüm sayılmaz.
 * Bu ayrımı ortadan kaldırmak `0 °C`yi yeniden "serin" gibi göstermek olurdu.
 *
 * ⚠️ OTOMATİK TERMAL KORUMA YOK (sahip kararı A-47 + Y2; L1-7.2 / i2-F-9): 48 °C üstü yalnız GÖRSEL uyarıdır
 * (`CoilParameterPanel` `SICAKLIK_UYARI_ESIGI_C` — istek gönderilmez, seans engellenmez / durdurulmaz). Burada düzeltilen
 * şey GÖSTERİMİN dürüstlüğüdür; operatör sıcaklığı bu göstergelerden izler.
 *
 * Kilit: `__tests__/kpiTempHonesty.test.tsx`.
 */
export function hesaplaOrtSicaklik(
  bagliBobinler: { connected?: boolean; objectTemp?: number; measuredFields?: string[] }[],
): { olcumVar: boolean; deger: number; olcenSayisi: number } {
  // D1.67 · Y6 (1-D inceleme i2-F-3): `measuredFields` varsa ölçüt O'dur — susan sensörün DONMUŞ değeri (> 0) ölçüm değil.
  const olcenler = (bagliBobinler || []).filter(
    (c) =>
      c &&
      c.connected !== false &&
      alanGosterilebilir(c, "objectTemp") &&
      typeof c.objectTemp === "number" &&
      c.objectTemp > 0,
  );
  if (olcenler.length === 0) return { olcumVar: false, deger: 0, olcenSayisi: 0 };
  const toplam = olcenler.reduce((s, c) => s + (c.objectTemp as number), 0);
  return { olcumVar: true, deger: toplam / olcenler.length, olcenSayisi: olcenler.length };
}
