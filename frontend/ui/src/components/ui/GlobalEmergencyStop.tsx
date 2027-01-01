// Author: mertaygn, cglrgrkn
/**
 * GlobalEmergencyStop — donanım çalışırken HER ekranda görünen acil durdurma.
 * =========================================================================
 * NEDEN: ACİL DURDUR yalnız üç yerde vardı — DashboardScreen, ControlScreen'in sayfa sonu ve
 * SessionProgressCard. Uygulamanın 10 rotasının 8'inde (Akıllı Teşhis, Ayarlar, Tedavi Geçmişi,
 * Hastalar, Raporlar, Sensörler, AI Geçmişi, Simülasyon) durdurma kontrolü YOKTU. Üstelik
 * ControlScreen'deki buton sticky değil: Manuel sekmede 8 bobinlik panelin altında kaldığından
 * ekran dışına kayıyordu. Otonom sürüş (AI Pro / AI-Auto) tam da AI Hub'dan başlatılabildiği
 * hâlde o ekranda hiç durdurma yoktu.
 *
 * Buton, seans bayrağından BAĞIMSIZ olarak "herhangi bir bobin çalışıyor VEYA aktif tedavi var"
 * durumunda belirir: AI Pro / fiziksel / başka istemci bobinleri enerjileyip session_* yayınlamaz,
 * bu yüzden yalnız `activeTreatment.isActive`e bakmak yanıltıcıdır (DashboardScreen'deki
 * `hardwareRunning` mantığının aynısı).
 */
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { platformAlert } from "@/services/apiClient";
import { seansSorulariniKapat } from "@/services/okBridge";
import { performEmergencyStop } from "@/services/emergencyStop";
import { emitToast } from "@/services/toastBridge";
import { estopTeyitsizMi, yerelTeyitsizDuyur } from "@/services/estopReasons";
import { useModulSuruyor } from "@/services/modules";
// I18N (T11a): metinler `kritikMetin` ile — katalog bozuk / anahtar eksik / i18n başlatılamamış olsa da sabit iki dilli yedek;
// react-i18next'e (Suspense / hazır-değil) BAĞLANMAZ. Kapı: tools/i18n/tests/test_i18n_crit_K5.py + GlobalEmergencyStop.I18N0.critical.test.tsx.
import { kritikMetin, useKritikDil } from "@/i18n/critical";
import { useStmUnknown } from "@/hooks/useStmUnknown";
import { useStopPress } from "@/hooks/useStopPress";
import { StopLabel } from "@/components/ui/StopLabel";
import { DrawnMark } from "@/components/ui/MenuStopBar";
import { TopLayer } from "@/components/ui/TopLayer";
import { useReportFloatingStop } from "@/components/ui/openWindows";
import { STOP_BAR_COMPACT_WIDTH, STOP_BAR_MIN_HEIGHT } from "@/components/ui/stopBarPlacement";

/**
 * WEB KATMANI (D1.E05 · İG-6.6): düğme `document.body`'ye portalla, `position: fixed` ve bu katmanla çizilir.
 * react-native-web her açık Modal'ı body düzeyinde `z-index: 9999` ile çizer; uygulama kökünün içindeki düğme o
 * katmanın ALTINDA kalıyordu (Modal açıkken dokunuş Modal'a gidiyordu, ölçüldü). Değer 32 bit tamsayının üst
 * sınırına yakın: başka bir tam ekran örtü (Modal, bildirim, rehber) kayan ACİL DURDUR'un üstüne çıkamaz.
 */
export const GES_WEB_KATMAN = 2147483000;
const webUstKatman = { position: "fixed", zIndex: GES_WEB_KATMAN } as unknown as ViewStyle;

export function GlobalEmergencyStop({
  bottomOffset = 0,
  compact = false,
  gizle = false,
  sol,
  genislik,
  onYukseklik,
  onDrawn,
}: {
  bottomOffset?: number;
  /**
   * SHP-12 a / SHP-13 g (Y551 — YALNIZ YERLEŞİM; görünme koşulu, davranış, STOP yolu DEĞİŞMEZ): sol kenar. Verilmezse güvenli alan +
   * boşluk (telefon, Y221 profil ekranı). Rayda (yan telefon / tablet) kabuk ray genişliğini ekler → çubuk menü simgelerini örtmez.
   */
  sol?: number;
  /**
   * SHP-12 a (Y551): masaüstünde çubuk SOL MENÜNÜN ALTINDA, menü genişliğinde — `sol`dan başlar, sağa yayılmaz; metin dar sütunda
   * KESİLMEZ (iki satır, Y222). Konum yine sabit + web'de body portalı (D1.E05: her Modal'ın üstünde).
   */
  genislik?: number;
  /** Çizilen yükseklik (görünmezken 0): kabuk menü listesinin altında bu kadar yer ayırır → menü ("Çıkış Yap") ÖRTÜLMEZ (SHP-14 l). */
  onYukseklik?: (h: number) => void;
  /** Y832: çubuk ekrana gelince `true`, kalkınca `false`; ölçü beklenmez. Kabuk yalnız sol menünün altındaki çubuk için verir. */
  onDrawn?: (drawn: boolean) => void;
  /** Kısa ekranda (yatay telefon) dar ve sağa hizalı çizilir — ASLA gizlenmez/küçülmez. */
  compact?: boolean;
  /**
   * Bu ROTA KENDİ durdurma düğmesini çiziyor mu? (sahip bildirimi 2026-09-12:
   * "seans başlatınca şu sol altta çıkan acil durdurma kutusunu kaldır zaten bir sürü var")
   *
   * ⚠️ KAPSAM BİLEREK DAR: sahibin gerekçesi FAZLALIKTIR, durdurmaya karşı olmak değil.
   * Uygulamanın 10 rotasının 8'inde (Akıllı Teşhis, Ayarlar, Geçmiş, Hastalar, Raporlar,
   * Sensörler, AI Geçmişi, Simülasyon) bu düğme TEK durdurma kontrolüdür ve otonom sürüş
   * tam da Akıllı Teşhis'ten başlatılabiliyor. Oralarda gizlemek, fazlalığı değil ERİŞİMİ
   * kaldırmak olurdu. Bu yüzden bayrak YALNIZ kendi düğmesi olan rotalarda true olur.
   * Kapı: `globalEstopScope.test.tsx`.
   */
  gizle?: boolean;
}) {
  const { snapshot, donanimBelirsiz } = useLiveData();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  useKritikDil(); // dil değişince yeniden çiz (abonelik bozulursa yedek dilde kalır)

  const running = (snapshot.coils ?? []).filter((c) => c?.running).length;
  const active = snapshot.activeTreatment?.isActive === true;

  // ⚠️ HASTA GÜVENLİĞİ — [ekranB-2, 2026-09-04 responsive denetimi]
  // STM seri bağlantısı koptuğunda `LiveDataContext.normalizeStmCoils` STM bobinlerini (`stmBobiniMi`: 1..`STM_BOBIN_SAYISI` = 7)
  // `running:false` yapar. Bu "bobin DURDU" değil, "durum BİLİNMİYOR" demektir: USB kopukken yazılım STOP'u karta ulaşamaz,
  // bobinler o sırada gerçekten sürülüyor olabilir (ESP yuvası bu normalleştirmeye girmez; ESP kapalı — Ö.4-Y7). Eski kod
  // belirsizliği "hiçbir şey çalışmıyor" sayıp acil durdurma düğmesini TAM DA operatörün en çok ihtiyaç duyduğu anda
  // gizliyordu. KURAL: bir kez "çalışıyor" gördüysek (bobin ya da aktif tedavi), STM yeniden çevrimiçi olup "durdu" diyene
  // kadar düğme EKRANDA KALIR. Hiç çalışmamışsa (donanımsız/demo makine) gürültü yapmaz.
  // D1.E03: kural TEK kaynakta (`useStmUnknown`) — kabuk söküm kapısı (`useTeardownGuard`) aynı ölçütü kullanır.
  // INC-A-41 (Y672 · K-b41, INC-B-30 sınıfı): bileşen başı kilit `useState(false)` ile başlar — STM bobinler sürülürken koptuysa SONRADAN takılan
  // çubuk (AccountMenu, Giriş / Karşılama, Kabin pencereleri) çalışmayı hiç görmediği için kendini çizmiyordu. Uygulama boyu kilit
  // (`donanimBelirsiz` — LiveDataProvider uygulama ömrünce yaşar) da okunur; yerel kilit yanında kalır (sağlayıcısız eski kapılar).
  const belirsiz = useStmUnknown(snapshot) || donanimBelirsiz === true;

  // ⚠️ D1.E04 · İG-6.7: TEYİTSİZ acil durdurmadan sonra düğme EKRANDA KALIR. Backend teyitten bağımsız `running:false`
  // yayınlar (canlı durumu sıfırlar) — bu "durdu" kanıtı DEĞİLDİR; eskiden düğme tam burada kalkıyordu (ölçüldü). Teyit:
  // backend `estop_teyit` (E-stop teyidi ya da kartın tüm-sıfır ACK'i). Yerel bayrak: bu düğmenin teyitsiz basışı (backend
  // iletisi gelmezse de); teyitli basış ya da backend teyidiyle kalkar.
  const [yerelTeyitsiz, setYerelTeyitsiz] = useState(false);
  const backendTeyitli = snapshot.estopTeyit?.teyitli === true;
  useEffect(() => {
    if (backendTeyitli) setYerelTeyitsiz(false);
  }, [backendTeyitli, snapshot.estopTeyit?.zaman]);
  // Y227 (BE 2b · sahip): teyitsiz durdurma düğmeyi YALNIZ durdurma ANINDA bobin / seans varsa ya da durum okunamadıysa tutar
  // (`calisiyordu !== false`; alan yoksa = eski backend → eski davranış). Boştayken verilen durdurmanın teyitsizliği düğmeyi tutmaz.
  const teyitsiz = estopTeyitsizMi(snapshot) || yerelTeyitsiz;
  // INC-A-61 (2): bu çubuğun kendi teyitsizliği tanıtım engeline de duyurulur (nedenler tek kaynakta: `services/estopReasons`).
  const [cubuk] = useState(() => ({}));
  useEffect(() => {
    yerelTeyitsizDuyur(cubuk, yerelTeyitsiz);
    return () => yerelTeyitsizDuyur(cubuk, false);
  }, [cubuk, yerelTeyitsiz]);
  // GI3 GI2-B.2: geliştirici modülü sürerken de görünür — modül sürüşü canlı anlık görüntüde YOK (panel Kontrol'den çıkınca sökülür,
  // modül sürmeye devam eder). Yalnız GÖRÜNÜRLÜK: basış aynı `performEmergencyStop` (sunucu modüllere de yayar).
  const modulSuruyor = useModulSuruyor();
  const gorunur = !gizle && (running > 0 || active || belirsiz || teyitsiz || modulSuruyor);
  // SHP-14 l: çubuk kalkınca kabuğun ayırdığı yer de kalkar (yükseklik bildirimi yalnız çizilirken gelir).
  useEffect(() => {
    if (!gorunur) onYukseklik?.(0);
  }, [gorunur, onYukseklik]);

  const onPress = async () => {
    // Çift-tık koruması YOK (bilinçli): panik anındaki ikinci dokunuş yutulmamalı. `busy` yalnız
    // görsel geri bildirim içindir, dokunuşu engellemez.
    setBusy(true);
    emitToast(kritikMetin("guvenlik.acilDurdur.gonderiliyor"), "info");
    const stop = performEmergencyStop();
    seansSorulariniKapat(); // YENİ-A16: STOP yola çıktıktan sonra; «7 bobin çalışıyor, durdur ve devam et» sorusu ekranda kalmaz
    const { confirmed, kartReddetti, calisiyordu } = await stop;
    setBusy(false);
    setYerelTeyitsiz(!confirmed && calisiyordu !== false); // Y227: kendi basışında da aynı kural
    if (confirmed) emitToast(kritikMetin("guvenlik.acilDurdur.durduruldu"), "success");
    else {
      // TD3: kart STOP'u reddettiyse eylem: gücü kes / USB'yi çıkar.
      if (kartReddetti)
        platformAlert(kritikMetin("guvenlik.acilDurdur.kartRedBaslik"), kritikMetin("guvenlik.acilDurdur.kartRedGovde"), { guvenlik: true });
      else platformAlert(kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), kritikMetin("guvenlik.acilDurdur.teyitsizGovde"), { guvenlik: true });
    }
  };
  const stopPress = useStopPress(onPress, true, undefined, true);

  const menuAlti = genislik !== undefined;
  const [barHeight, setBarHeight] = useState(STOP_BAR_MIN_HEIGHT);
  useReportFloatingStop(cubuk, gorunur && !menuAlti ? barHeight : 0);

  if (gizle) return null;
  if (!running && !active && !belirsiz && !teyitsiz && !modulSuruyor) return null;

  // D1.E05: web'de body düzeyine portal + en üst katman (her açık Modal'ın üstünde); native'de yerinde.
  return (
    <TopLayer>
      <View
        style={[
          styles.wrap,
          compact && styles.wrapCompact,
          menuAlti && styles.wrapMenuAlti,
          Platform.OS === "web" && webUstKatman,
          {
            bottom: bottomOffset + insets.bottom + spacing.md,
            left: sol ?? Math.max(spacing.md, insets.left),
            ...(menuAlti ? { width: genislik } : { right: Math.max(spacing.md, insets.right) }),
          },
        ]}
        pointerEvents="box-none"
        onLayout={(e) => {
          const height = Math.ceil(e.nativeEvent.layout.height);
          setBarHeight(Math.max(STOP_BAR_MIN_HEIGHT, height));
          onYukseklik?.(height);
        }}
      >
        {onDrawn ? <DrawnMark onChange={onDrawn} /> : null}
        <Pressable
          // INC-A-23 (K15): öğretici (A:G8) çubuğu metinle değil bu kararlı kimlikle hedefler — dil / durumdan bağımsız, basılabilir öğede.
          testID="acil-durdur-cubugu"
          {...stopPress}
          style={[styles.btn, compact && styles.btnCompact, menuAlti && styles.btnMenuAlti]}
          accessibilityRole="button"
          accessibilityLabel={kritikMetin("guvenlik.acilDurdur.erisimEtiketi")}
          accessibilityHint={kritikMetin("guvenlik.acilDurdur.erisimIpucu")}
        >
          {/* INC-A-7 + INC-D-45 (Y222 metin KESİLMEZ): HER kipte (menü altı · yüzen · compact · ray) satır sınırı / küçültme YOK — web
              (telefon da react-native-web) `adjustsFontSizeToFit` uygulamaz, tek satır sınırı "…" ile keser: teyitsiz etiketin olumsuzluğu
              ("bildirmedi") düşüyor, metin tersine okunabiliyordu. Çubuk ortalı ikinci satıra iner; düğme yalnız minHeight taşır (büyür). */}
          <StopLabel
            textStyle={styles.text}
            text={busy
              ? kritikMetin("guvenlik.acilDurdur.durduruluyor")
              : teyitsiz
                ? kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz")
                : belirsiz
                  ? kritikMetin("guvenlik.acilDurdur.dugmeBaglantiYok")
                  : kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme")}
          />
        </Pressable>
      </View>
    </TopLayer>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    // left/right inline verilir (yatay çentik güvenli alanı) — bkz. render.
    alignItems: "center",
    zIndex: 10000,
  },
  wrapCompact: { alignItems: "flex-end" },
  btn: {
    backgroundColor: colors.stop,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    // ⚠️ HASTA GÜVENLİĞİ: taban ölçekle küçülmez — rs(52) 320 px'te 44'ün ALTINA (41) iniyordu.
    minHeight: Math.max(touch.min, rs(52)),
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
    maxWidth: rs(520),
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: rs(4) },
    elevation: 12,
    borderWidth: 2,
    borderColor: "#fff3",
  },
  // Kısa ekranda dar ama TAM metinli (metin sarar — INC-D-45); asla gizlenmez.
  btnCompact: { maxWidth: STOP_BAR_COMPACT_WIDTH, paddingHorizontal: spacing.md },
  // SHP-12 a: menü sütununda düğme sütunu DOLDURUR (aynı yükseklik + renk); dar sütunda yatay iç boşluk küçülür, metin sarar (INC-A-7).
  wrapMenuAlti: { alignItems: "stretch" },
  btnMenuAlti: { maxWidth: "100%", paddingHorizontal: spacing.md },
  text: { color: colors.onStop, fontWeight: "800", fontSize: rf(15), letterSpacing: 0.4, textAlign: "center" },
});
