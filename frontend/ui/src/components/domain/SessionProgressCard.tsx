// Author: mertaygn, cglrgrkn
/**
 * SessionProgressCard — süren seansın kartı (tasarım s. 12, 91, 141, 146): kalan süre en büyük yazı, altında Durdur ve ACİL DURDUR; geniş
 * ekranda sağda çalışan bobinlerin çizimi. Ana Ekran ve Seans aynı kartı çizer.
 */
import { StyleSheet, Text, View, TouchableOpacity, Animated as RNAnimated, Easing as RNEasing, useWindowDimensions } from "react-native";
import { useEffect as useEff, useRef as useR, type ReactNode, type RefObject } from "react";
import { Radio } from "lucide-react-native";
import { CabinDrawing, type CabinDrawingProps } from "@/components/ui/CabinDrawing";
import { StopLabel } from "@/components/ui/StopLabel";
import { StopSquare } from "@/components/ui/StopSquare";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useStopPress } from "@/hooks/useStopPress";
import { inResearchProfile } from "@/services/activeProfile";
import type { Design } from "@/theme/design";
import { longestWordWidth } from "@/theme/fonts";
import { colors, radius } from "@/theme/tokens";
import { canliYogunluk, YOGUNLUK_ETIKETI_BUYUK } from "@/utils/intensityView";
import { frekansDegeri } from "@/utils/frequencyText";
import { STARTING_SECONDS } from "@/utils/sessionFreshness";
import { hedefEtiketi, modEtiketi } from "@/utils/sessionValueTag";
import { useTranslation } from "react-i18next";
import { kritikMetin, useKritikDil } from "@/i18n/critical";
import { ondalikMetni } from "@/i18n/lang";
import { clockText } from "@/utils/clockText";
import type { BaslatmaTuru } from "@/types/domain";

interface Props {
  isActive: boolean;
  mode: string;
  elapsedSec: number;
  remainingSec: number;
  durationSec: number;
  frequencyHz: number;
  /** REÇETE yoğunluğu (operatörün yazdığı; cihaza gönderilmez). */
  intensityMt: number;
  /**
   * ÖLÇÜLEN yoğunluk — STM sensöründen gelen SEANS TEPE |B| (mT).
   * ⚠️ null/undefined = ölçüm YOK (0 DEĞİL) → kart reçete değerine düşer ve etiket "(kayıt)" olur.
   */
  measuredIntensityMt?: number | null;
  /**
   * SEANS BOYU en büyük ölçülen |B| (mT). `measuredIntensityMt` ANLIK (son saniyenin
   * tepesi) iken bu asla düşmez ve kayda/PDF'e giren sayıdır.
   * ⚠️ null/undefined = ölçüm YOK → tepe rozeti HİÇ çizilmez (0 gösterilmez).
   */
  measuredPeakMt?: number | null;
  /** D1.89: AI Pro'nun bobin 1 plan duty'si (%) — mT DEĞİL; reçete ve ölçüm yokken "DUTY" etiketiyle gösterilir. */
  dutyTemsilYuzde?: number | null;
  /** ODD K-11: AI Pro ODAK seansında seçilen doz (mT) ve planın sürdüğü bobin sayısı — "DUTY (AI planı, bobin 1)" yerine. */
  odakDozMt?: number | null;
  odakBobinSayisi?: number | null;
  /** KT1 (Y395): kartın SÜRDÜĞÜ bobinlerin frekansları (ACK) — bobinler farklı frekanstaysa çip aralığı gösterir. */
  bobinFrekanslari?: number[] | null;
  /** KT1b (istem 89 · Y402): seans hangi Kontrol düğmesiyle başladı — "Başlatma: Toplu Başlat / Bobin Ayarlarıyla Başlat". */
  baslatmaTuru?: BaslatmaTuru | null;
  /** BG20: Hazır ayar hedefi — kart yalnız "Otomatik" diyordu, hangi hedefle başladığı görünmüyordu. */
  hedef?: string | null;
  onStop: () => void;
  onEmergencyStop: () => void;
  loading?: boolean;
  /** Acil durdurma komutu uçuşta mı (buton metnini değiştirir; buton DEVRE DIŞI KALMAZ). */
  stopping?: boolean;
  /** Bağlantı bayat/çevrimdışı: gösterilen süre/değerler GERÇEK ZAMANLI DOĞRULANAMIYOR → görsel işaretle. */
  stale?: boolean;
  /** `stale` iken: ACİL DURDUR'dan sonra bobinlerin durduğu doğrulandı (`stoppedByLatch`) → bağlantı uyarısı yerine durduğu yazar. */
  stopped?: boolean;
  /** Bağlantı ve kart yerinde, yalnız seansın İLK ölçümü bekleniyor: ilk `STARTING_SECONDS` sn "doğrulanamadı" yerine "başlıyor" yazar. */
  awaitingFirstData?: boolean;
  /** AI Pro duraklıyor: süre ilerlemiyor; "KALAN" yanında yazar. */
  paused?: boolean;
  /** Hastanın / örneğin satırı ("Pamuk · Kedi · Sahip: Ayşe"); rozetin yanında yazar. */
  subject?: ReactNode;
  /** Kabin çizimi: genişte sağda, darda düğmelerin altında. */
  cabin?: Pick<CabinDrawingProps, "running" | "connected" | "content">;
  /** UX-023 gizle mantığı: kartın ACİL DURDUR düğmesinin ref'i — ekran (Kontrol) `KendiDurdurmaIsareti hedef`'ine verir; kayan çubuk
   *  yalnız düğme görünür alandayken gizlenir. İşaret ekranda kalır (D5.E2 kapalı dünya: işaret yalnız ekran bileşeninde). */
  acilDurdurRef?: RefObject<View | null>;
}

/**
 * KRİTİK SAYISAL ALAN sözleşmesi: tek satır, sığmıyorsa KÜÇÜLTÜLEREK sığdırılır, sistem yazı
 * ölçeği burada 1,1 ile daha sıkı tavanlanır. Süre asla kırpılmaz/sarılmaz.
 */
const SURE_METNI = {
  numberOfLines: 1,
  adjustsFontSizeToFit: true,
  minimumFontScale: 0.6,
  maxFontSizeMultiplier: 1.1,
} as const;

/** Kabin çizimi ancak bu genişlikte yana sığar: daha darında ACİL DURDUR eski enini koruyamaz. */
const CABIN_BESIDE_MIN = 940;

export function SessionProgressCard({
  isActive,
  mode,
  elapsedSec,
  remainingSec,
  durationSec,
  frequencyHz,
  intensityMt,
  measuredIntensityMt = null,
  measuredPeakMt = null,
  dutyTemsilYuzde = null,
  odakDozMt = null,
  odakBobinSayisi = null,
  bobinFrekanslari = null,
  baslatmaTuru = null,
  hedef = null,
  onStop,
  onEmergencyStop,
  loading = false,
  stopping = false,
  stale: staleData = false,
  stopped: coilsStopped = false,
  awaitingFirstData = false,
  paused = false,
  subject,
  cabin,
  acilDurdurRef,
}: Props) {
  const { t } = useTranslation();
  const d = useDesign();
  const styles = useDesignStyles(createStyles);
  const { contentWidth, width } = useResponsive();
  const { fontScale } = useWindowDimensions();
  const narrow = d.phone && width < NARROW_PHONE;
  useKritikDil(); // ACİL DURDUR yazıları (kritikMetin) dil değişince yeniden çizilir
  const stopPress = useStopPress(onStop);
  const emergencyPress = useStopPress(onEmergencyStop, true, acilDurdurRef, true);
  // Telefonda seçilen yazı tipi genişse «EMERGENCY» düğmeden taşardı: düğme en uzun sözcükten dar olmaz (yalnız büyür, Y221).
  const emergencyMin = d.phone ? { minWidth: longestWordWidth(kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme"), d.type.body, fontScale) + 2 * d.space.xs } : null;
  // Durdur'un eni iki hâlinin en uzun sözcüğüne göredir («Durd / ur» diye bölünmez) ve basınca değişmez: ACİL DURDUR parmağın altından kaymaz.
  const stopLabels = [t("kontrol.panel.durdur"), t("kontrol.ekran.durduruluyor")];
  const stopIcon = d.control.icon - 3;
  const stopMin = d.phone ? { minWidth: longestWordWidth(stopLabels.join(" "), d.type.body, fontScale) + stopIcon + 3 * d.space.sm + 2 } : null;
  // Bir kez doğrulanmış veri geldiyse sonraki kesinti uyarıdır: "başlıyor" yalnız ilk ölçümden önce.
  const sawFreshData = useR(false);
  if (!isActive) sawFreshData.current = false;
  else if (!staleData) sawFreshData.current = true;
  const stopped = staleData && coilsStopped;
  const starting = staleData && !stopped && awaitingFirstData && !sawFreshData.current && elapsedSec <= STARTING_SECONDS;
  const stale = staleData && !starting && !stopped;
  const progress = durationSec > 0 ? Math.min(1, elapsedSec / durationSec) : 0;
  const indefinite = durationSec <= 0; // #72: süresiz seans → 00:00/%0 yerine "Süresiz"
  const pulseAnim = useR(new RNAnimated.Value(1)).current;
  const frekans = frekansDegeri(frequencyHz, bobinFrekanslari); // KT1: kartın sürdüğü bobin frekansları
  const yogunluk = canliYogunluk({ intensityMt, measuredIntensityMt, dutyTemsilYuzde, odakDozMt, odakBobinSayisi });

  useEff(() => {
    // Bayat veride nabız animasyonunu DURDUR: "canlı çalışıyor" izlenimi verme.
    if (!isActive || staleData) {
      pulseAnim.setValue(1);
      return;
    }
    // SHP-17: SONSUZ nabız kalktı (telefonda boşta ~66 kare / sn, bir çekirdeğin %26–41'i) → seans başlayınca / veri tazelenince 2 atım.
    const loop = RNAnimated.loop(
      RNAnimated.sequence([
        // INC-A-27: nabız YALNIZ durum noktasında (8 px'te 1,08 görünmez → 1,5); kart ölçeklenmez (komşu karta değmez).
        RNAnimated.timing(pulseAnim, { toValue: 1.5, duration: 1000, easing: RNEasing.ease, useNativeDriver: true }),
        RNAnimated.timing(pulseAnim, { toValue: 1.0, duration: 1000, easing: RNEasing.ease, useNativeDriver: true }),
      ]),
      { iterations: 2 },
    );
    loop.start();
    return () => loop.stop();
  }, [isActive, staleData]);

  // INC-D-61: kart yalnız etkin seansta çizilir (UX-005; Kontrol ve Ana Ekran da öyle çağırır) — etkin değilken "AKTİF SEANS" asla görünmez.
  if (!isActive) return null;

  const sureStili = (metin: string) => (metin.length >= 6 ? styles.longTime : null);
  const remaining = indefinite ? t("seans.kart.suresiz") : clockText(remainingSec);
  const beside = !d.phone && contentWidth >= CABIN_BESIDE_MIN;
  const drawing = cabin ? (
    <CabinDrawing
      {...cabin}
      maxWidth={beside ? 260 : 220}
      accessibilityLabel={t("ana.kabinEtiketi", { bagli: cabin.connected.length, calisan: cabin.running?.length ?? 0 })}
      testID="seans-kabin"
    />
  ) : null;
  const start = baslatmaTuru ? (baslatmaTuru === "toplu" ? t("seans.kart.baslatmaToplu") : t("seans.kart.baslatmaBobin")) : null;

  return (
    <View style={[styles.card, stale && styles.staleCard, stopped && styles.stoppedCard]}>
      <View style={styles.body}>
        <View style={styles.header}>
          <View style={[styles.badge, (stale || starting) && styles.staleBadge, stopped && styles.stoppedBadge]}>
            <RNAnimated.View testID="seans-nabiz-noktasi" style={{ transform: [{ scale: pulseAnim }] }}>
              {stopped ? <StopSquare color={colors.text} size={d.type.small + 1} /> : <Radio color={stale || starting ? colors.warn : colors.good} size={d.type.small + 1} />}
            </RNAnimated.View>
            <Text style={[styles.badgeText, (stale || starting) && styles.staleText, stopped && styles.stoppedText]}>
              {stopped ? kritikMetin("guvenlik.acilDurdur.durduruldu") : stale ? t("seans.kart.veriDogrulanmadi") : starting ? t("seans.kart.basliyor") : (inResearchProfile() ? t("seans.kart.aktifSeansArastirma") : t("seans.kart.aktifSeans"))}
            </Text>
          </View>
          {subject}
          <View style={styles.modeRow}>
            <Text style={styles.mode}>{modEtiketi(t, mode)}</Text>
            {start ? <Text style={styles.mode} testID="seans-baslatma-turu">{start}</Text> : null}
            {hedef ? <Text style={styles.mode} testID="seans-hedef">{t("seans.kart.hedef", { hedef: hedefEtiketi(t, hedef) })}</Text> : null}
          </View>
        </View>

        {stale && (
          <Text style={styles.staleNote} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t("seans.kart.bayatBaglanti")}
          </Text>
        )}

        {/* SHP-13 d: satır sarar, süre bloğu daralmaz — "175:17" gibi altı karakterlik süre kesilmez. */}
        <View style={styles.figures}>
          {/* BG79: bayatken süre son doğrulanan değerde durur (`useShownSessionTime`); işleyen süre sanılmasın diye yazar. */}
          <Figure label={stale ? t("seans.kart.kalanSonBilinen") : paused || stopped ? t("seans.kart.kalanDurdu") : t("seans.kart.kalan")}>
            <Text
              style={[styles.remaining, sureStili(indefinite ? "" : remaining), indefinite ? styles.quiet : remainingSec < 60 && styles.lastMinute]}
              {...SURE_METNI}
            >
              {remaining}
            </Text>
          </Figure>
          <Figure label={stale ? t("seans.kart.gecenSonBilinen") : t("seans.kart.gecen")}>
            <Text style={styles.figure} {...SURE_METNI}>{clockText(elapsedSec)}</Text>
          </Figure>
          {/* 2.4.5 #16: seansın frekansı bilinmiyorsa (AI Pro duraklarken çalışan bobin yok, kopya 0) "0 Hz" yazılmaz, satır çizilmez. */}
          {frekans !== "0" ? (
            <Figure label={t("seans.kart.frekans")}>
              <Text style={styles.figure}>{`${frekans} Hz`}</Text>
            </Figure>
          ) : null}
          {/* ⚠️ İKİ FARKLI YOĞUNLUK — ETİKET HANGİSİ OLDUĞUNU SÖYLER.
              M3 (denetim 2026-09-03): reçete mT'si CIHAZA GÖNDERİLMEZ (STM/ESP paketi mT
              taşımaz), yalnız kayda yazılır; FREKANS ile yan yana eşit gösterilince operatör
              uygulanan doz sanıyordu → "(kayıt)" etiketi o beklentiyi düzeltir.
              2026-09-11 (sahip): STM'e MLX90393 bağlandı → GERÇEK ölçüm varken onu göster ve
              etiketi "(ölçülen)" yap. ⚠️ Ölçüm yokken 0 GÖSTERİLMEZ: reçeteye düşülür ve
              etiket yine "(kayıt)" olur — "0 mT ölçtük" demek, ölçmediğimizi ölçtük demektir.
              D1.89: kural TEK KAYNAKTA (`canliYogunluk`): reçete yoksa "—" (eskiden "0 mT"); AI Pro'nun bobin 1 duty'si
              "DUTY … %x" (eskiden "YOĞUNLUK (kayıt) 37 mT"). */}
          <Figure label={YOGUNLUK_ETIKETI_BUYUK[yogunluk.tur]}>
            <Text style={styles.figure}>{yogunluk.deger}</Text>
          </Figure>
          {/* SEANS TEPESİ — ayrı rozet, ayrı soru.
              "Şu an ne veriyoruz" (ölçülen, saniyelik) ile "bu seansta en fazla ne verdik"
              (tepe) farklı sayılardır: anlık değer darbe fazına ve ayar değişimine göre
              oynar, tepe ise asla düşmez. Tek rozette birleştirmek operatörü yanıltırdı —
              frekansı değiştirince düşmeyen bir "ölçüm" görürdü.
              ⚠️ Ölçüm yokken ÇİZİLMEZ: 0 göstermek "0 mT ölçtük" demektir. */}
          {measuredPeakMt != null && (
            <Figure label={inResearchProfile() ? t("seans.kart.tepeArastirma") : t("seans.kart.tepe")}>
              <Text style={styles.figure}>{`${ondalikMetni(measuredPeakMt, 2)} mT`}</Text>
            </Figure>
          )}
        </View>

        {/* Yüzde seansın ilerlemesidir: çubuğun yanında durur. Yoğunluğun satırındayken "12 mT … %4" yoğunluğun yüzdesi sanılıyordu. */}
        <View style={styles.progress}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` as any }]} />
          </View>
          <Text style={styles.percent}>{indefinite ? "∞" : t("ai.ortak.yuzde", { deger: Math.round(progress * 100) })}</Text>
        </View>

        <View style={[styles.buttons, d.phone && styles.buttonsPhone]}>
          {/* ⚠️ D1.82 · Y47 (sahip): durdurma düğmesi istek sürerken KİLİTLENMEZ. Eskiden `disabled={loading}` idi:
              başlatma ya da durdurma isteği askıdayken (≤ 8 sn) ikinci basış yutuluyordu. `loading` yalnız etikettir;
              ikinci basış yeni bir `/session/stop` gönderir (idempotent). Ortak `Button` çift basışı yuttuğu için burada kullanılmaz. */}
          <TouchableOpacity style={[styles.stop, d.phone && styles.stopPhone, stopMin]} {...stopPress}
            accessibilityRole="button" accessibilityState={{ busy: loading }}
            accessibilityLabel={inResearchProfile() ? t("seans.kart.durdurEtiketiArastirma") : t("seans.kart.durdurEtiketi")}>
            <StopSquare color={colors.text} size={stopIcon} />
            <Text style={styles.stopText}>{loading ? stopLabels[1] : stopLabels[0]}</Text>
          </TouchableOpacity>
          {/* ACİL DURDUR asla disabled DEĞİL (panik anında dokunuş yutulmamalı); yalnız durum yazısı değişir. Eni ve boyu eski düğmeden
              küçük olamaz (Y221, Y551). */}
          <TouchableOpacity ref={acilDurdurRef} style={[styles.emergency, d.phone && styles.emergencyPhone, emergencyMin]} {...emergencyPress}
            accessibilityRole="button" accessibilityState={{ busy: stopping }}
            accessibilityLabel={kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi")}>
            {/* Y222 (sahip): dar ekranda yazı KESİLMEZ ve KISALTILMAZ — satır sınırı yok, sığmazsa iki satıra iner. */}
            <StopLabel
              stacked={d.phone}
              bare={narrow}
              textStyle={narrow ? [styles.emergencyText, styles.emergencyNarrow] : styles.emergencyText}
              text={stopping ? kritikMetin("guvenlik.acilDurdur.durduruluyor") : kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme")}
            />
          </TouchableOpacity>
        </View>

        {/* 2.4.5 #8: çizim süreden önce durunca telefonda kalan süre yüzen ACİL DURDUR'un arkasında kalıyordu. */}
        {beside ? null : drawing}
      </View>
      {beside && drawing ? <View style={styles.cabin}>{drawing}</View> : null}
    </View>
  );
}

/** Bu pencere genişliğinin altında düğmeye hem simge hem "TÜM BOBİNLER" sığmaz; düğme büyümesin diye simge çizilmez, yazı bir punto küçülür (Y222). */
const NARROW_PHONE = 380;

function Figure({ label, children }: { label: string; children: ReactNode }) {
  const styles = useDesignStyles(createStyles);
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    card: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.accent },
    staleCard: { borderColor: colors.warnLine },
    stoppedCard: { borderColor: colors.line },
    body: { flex: 1, minWidth: 0, gap: d.space.md, padding: d.layout.pad },
    cabin: { width: 260 + 2 * d.space.lg, paddingHorizontal: d.space.lg, justifyContent: "center", borderLeftWidth: 1, borderLeftColor: colors.line },
    header: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: d.space.md, rowGap: d.space.xs },
    badge: { flexDirection: "row", alignItems: "center", gap: d.space.sm - 2, paddingHorizontal: d.space.md - 2, paddingVertical: d.space.xs, borderRadius: radius.pill, backgroundColor: colors.goodSoft },
    badgeText: { color: colors.good, fontSize: d.type.small, fontWeight: "700" },
    staleBadge: { backgroundColor: colors.warnSoft },
    staleText: { color: colors.warn },
    stoppedBadge: { backgroundColor: colors.surfaceSelected },
    stoppedText: { color: colors.text },
    modeRow: { maxWidth: "100%", flexDirection: "row", flexWrap: "wrap", columnGap: d.space.md },
    mode: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    staleNote: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
    figures: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: d.phone ? d.space.lg : d.space.xl, rowGap: d.space.sm },
    label: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "600" },
    remaining: { color: colors.text, fontSize: d.type.figure, lineHeight: Math.round(d.type.figure * 1.15), fontWeight: "700", fontVariant: ["tabular-nums"] },
    longTime: { fontSize: Math.round(d.type.figure * 0.8) },
    lastMinute: { color: colors.dangerText },
    quiet: { color: colors.textSecondary },
    figure: { color: colors.text, fontSize: d.type.section, fontWeight: "600", fontVariant: ["tabular-nums"] },
    // Satırın boyu yazınındır, çubuğunki `track`'in: satıra sabit yükseklik verilince telefon yüzde yazısının altını kesiyordu.
    progress: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    percent: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    track: { flex: 1, height: d.space.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceSelected, overflow: "hidden" },
    fill: { height: "100%", borderRadius: radius.pill, backgroundColor: colors.accent },
    buttons: { flexDirection: "row", gap: d.space.md },
    // Telefonda iki düğme en küçük enleriyle yan yana sığmıyorsa alt alta gelir, ikisi de satırı doldurur. Yan yanayken paylar eskisi gibidir
    // (1 : 1,3) ve Durdur'a yer açmak için ACİL DURDUR daralmaz (Y221, Y551).
    buttonsPhone: { flexWrap: "wrap" },
    stopPhone: { flexShrink: 0, flexBasis: "41%" },
    stop: {
      flex: 1, minHeight: d.control.main, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: d.space.sm,
      paddingHorizontal: d.space.sm, borderRadius: radius.control, borderWidth: 1, borderColor: colors.controlLine,
    },
    stopText: { flexShrink: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    // Eski düğme: telefonda 134 × 62, bilgisayarda kartın yarısı × 48.
    emergency: {
      flex: d.phone ? 1.3 : 2.4, minHeight: d.control.main, alignItems: "center", justifyContent: "center",
      paddingHorizontal: d.space.sm, borderRadius: radius.control, backgroundColor: colors.stop,
    },
    emergencyPhone: { flexShrink: 0, flexBasis: "54%", minHeight: 62, paddingHorizontal: d.space.xs },
    emergencyNarrow: { fontSize: d.type.body },
    emergencyText: { color: colors.onStop, fontSize: d.type.body + 1, fontWeight: "800", textAlign: "center" },
  });
