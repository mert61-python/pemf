// Author: mertaygn, cglrgrkn
import { useEffect, useRef } from "react";
import { StyleSheet, Text, View, TouchableOpacity } from "react-native";
import { Clock, HeartPulse, RadioTower, Wifi } from "lucide-react-native";
import { CoilCard } from "@/components/domain/CoilCard";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { ObservationNotesModal } from "@/components/domain/ObservationNotesModal";
import { useGozlemNotuKenari } from "@/hooks/useGozlemNotuKenari";
import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { bobinKartiVerisi } from "@/utils/kabinSensoru";
import { Card } from "@/components/ui/Card";
import { MetricCard } from "@/components/ui/MetricCard";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { StatusPill } from "@/components/ui/StatusPill";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { SystemInfoPanel } from "@/components/domain/SystemInfoPanel";
import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";
import { colors, spacing, typography, rf, rs, layoutMax, radius, YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { useSessionControl } from "@/hooks/useSessionControl";
import { espEtkinMi, gorunurBobinler } from "@/services/bobinGorunurlugu";
import { canliYogunluk, YOGUNLUK_ETIKETI } from "@/utils/yogunlukGosterimi";
import { modEtiketi } from "@/utils/seansDegerEtiketi";
import { KendiDurdurmaIsareti } from "@/components/ui/KendiDurdurmaKontrolu";
import { donanimRozetDurumu } from "@/components/domain/StmUyumBandi";
import { useTranslation } from "react-i18next";
import { kritikMetin, useKritikDil } from "@/i18n/kritik";
import { useUserMode } from "@/context/UserModeContext";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { etkinBicimYereli } from "@/i18n/dil";
import { useAppNav } from "@/context/AppNavContext";

export function DashboardScreen() {
  const { t } = useTranslation();
  useKritikDil(); // ACİL DURDUR yazıları (kritikMetin) dil değişince yeniden çizilir
  const { snapshot, wsConnected, eslesmemis, sonVeriZamani, telemetryStale } = useLiveData();
  // UX-101: bağlantı yokken eski değerler "gerçek" gibi sunulmaz — soluk + "son bilinen HH:MM"; "Sistem Hazır" yerine "Cihaza bağlı
  // değil". Bağlantı / zaman her çizimde bağlamdan okunur (geç gelen veri: bağlantı gelince gösterge kalkar). Kırmızı bant kabukta KALIR.
  const baglantiYok = !wsConnected;
  const sonBilinen = sonVeriZamani
    ? t("ana.sonBilinen", { saat: new Date(sonVeriZamani).toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit" }) })
    : t("ana.degerlerDogrulanamadi");
  // SHP-6: eşleşmesi kaldırılmış / eşleştirilmemiş telefon, soketi de kapalıyken "ÇEVRİMDIŞI" değil EŞLEŞTİRİLMEMİŞ der (kırmızı) —
  // cihaz ağda; eksik olan eşleşme. Açık ve geçerli soket varken (başka cihazın 401'i) CANLI doğrudur.
  const eslesmemisGoster = eslesmemis === true && !wsConnected;
  const { userMode } = useUserMode();
  const arastirmaProfili = userMode === "researcher"; // ODD K-2: «Hasta Özeti» → araştırmada «Örnek Özeti»
  const {
    emergencyStop, isActive: seansAktif, treatment, elapsedSec, remainingSec, stopSession, sessionStopping, stopping, loading, benimse,
    durdurmaTeyitsiz, dbSessionId,
  } = useSessionControl();
  // UX-098: kendi düğmesi telefonda sayfanın çok altında (1 034 px) — işaret yalnız düğme görünür alandayken kayan çubuğu gizler.
  const acilDurdurRef = useRef<View>(null);
  // UX-098 (G5b, Y562 karar 6) + UX-010: seans sürerken Ana Ekran'ın EN ÜSTÜNDE Kontrol'deki seans kartının AYNISI (geçen / kalan, çubuk,
  // Durdur + ACİL DURDUR) — aynı kanca, aynı sayaç: Ana Ekran "KALAN 30 dk" derken Kontrol 29:13 demez. Davranış aynen, yalnız yer.
  const kartAcilDurdurRef = useRef<View>(null);
  // Y212 · S-D67.11 (Kontrol ile AYNI kural): açılıştan SONRA başka istemcide / AI Pro'da başlatılan seans (WS'te YOK → VAR geçişi) benimsenir
  // — geç gelen veri: kart, seans sonradan gelince de çizilir. Açılıştaki seans kancanın `/session/active` okumasından gelir.
  const wsSeans = snapshot.activeTreatment?.isActive === true ? snapshot.activeTreatment : null;
  const wsSeansVardiRef = useRef(wsSeans !== null);
  useEffect(() => {
    const gecis = wsSeans !== null && !wsSeansVardiRef.current;
    wsSeansVardiRef.current = wsSeans !== null;
    if (gecis && wsSeans && !seansAktif && !loading && !stopping) benimse(wsSeans);
  }, [wsSeans, seansAktif, loading, stopping, benimse]);
  // Kart TEK değere bağlı: kanca seansı açarken değerleri de aynı anda kurar (`isActive` ⇒ `treatment`); UX-010 gizlemeleri de buna bakar.
  const seansKarti = seansAktif && treatment ? treatment : null;
  const { selectedPatient } = useAppNav();
  // INC-A-28 (DG-1): Ana Ekran'daki seans kartından durdurulan seansın da gözlem notu sorulur — Kontrol'le AYNI kural (UX-001: teyitsiz
  // durdurmada ve ACİL DURDUR mandalı kuruluyken açılmaz; enerjili bobin varken görünmez).
  const { gozlem, kapat: gozlemKapat } = useGozlemNotuKenari({
    isActive: seansAktif,
    treatment,
    patientName: selectedPatient?.name || snapshot.patient?.name || "",
    dbSessionId: dbSessionId ?? null,
    durdurmaTeyitsiz,
    mandalAktif: snapshot.estopMandali?.aktif === true,
  });

  // CRASH-GUARD: `snapshot` bir WS `snapshot` mesajı ya da HTTP fallback ile TÜMÜYLE değiştirilir
  // (merge değil). Gövde `activeTreatment` içermezse `at.isActive` TypeError atıyor, ErrorBoundary
  // devreye girip Ana Ekran'ı hata kartına çeviriyordu — ve ACİL DURDUR butonu o ekranda olduğu için
  // donanım çalışırken durdurma kontrolü EKRANDAN KAYBOLUYORDU. Aynı dosyanın `coils` erişimi zaten
  // `?? []` kullanıyordu; asimetri kapatıldı.
  const at = snapshot.activeTreatment ?? { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
  // ⚠️ İŞ 5 BURADA DA KAÇMIŞTI (sahip: "7 bobinli sistem"). Ana Ekran hem slot 8 kartını
  // ÇİZİYOR hem de "/8" yazıyordu: ESP sökülü olduğu için var olmayan bir bobin varmış gibi
  // sunuluyor, üstelik payda hiçbir zaman dolmadığı için sistem daima eksik görünüyordu.
  // Kural TEK KAYNAKTA: `gorunurBobinler` (STM 1-7 daima + ESP slotu YALNIZ ortaya çıkınca).
  const coils = gorunurBobinler(snapshot.coils ?? []);
  const yogunluk = canliYogunluk(at);
  const connectedCount = coils.filter((c) => c.connected).length;
  // Payda SABİT DEĞİL: ESP geri takılırsa slot 8 görünür olur ve payda kendiliğinden 8 olur.
  const coilTotal = coils.length;
  const runningCount = coils.filter((c) => c.running).length;
  // GÜVENLİK: E-stop + "çalışıyor" göstergesi seans-bayrağından BAĞIMSIZ olmalı. AI Pro
  // (/ai/pro/start, kimliksiz uzaktan başlatılabilir) / fiziksel / başka-istemci bobinleri
  // enerjiler ama session_* yayınlamaz → at.isActive false kalır. runningCount>0 iken E-stop
  // GİZLİ kalırsa operatör "Sistem Hazır" sanır, oysa donanım hastanın üzerinde çalışıyordur.
  const hardwareRunning = at.isActive || runningCount > 0;

  return (
    <View style={styles.container}>
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
      {/* UX-098 / UX-010: seans sürerken EN ÜSTTE seans kartı (hasta · geçen / kalan · [Durdur] [ACİL DURDUR]). Kartın ACİL DURDUR'u kendi
          işaretini taşır (görünür alandayken kayan çubuk gizlenir — Kontrol'deki UX-023 yöntemi). Aşağıdaki yapışkan ACİL DURDUR AYNEN kalır. */}
      {seansKarti ? (
        <View style={styles.seansKartiKap} testID="ana-seans-karti">
          {snapshot.patient?.name ? (
            <Text style={styles.seansHasta} numberOfLines={2} testID="ana-seans-hasta">
              {[snapshot.patient.name, snapshot.patient.species].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          <SessionProgressCard
            isActive
            mode={seansKarti.mode}
            elapsedSec={elapsedSec}
            remainingSec={remainingSec}
            durationSec={seansKarti.durationSec}
            frequencyHz={seansKarti.frequencyHz}
            intensityMt={seansKarti.intensityMt}
            measuredIntensityMt={seansKarti.measuredIntensityMt ?? (wsSeans ? wsSeans.measuredIntensityMt ?? null : null)}
            measuredPeakMt={seansKarti.measuredPeakMt ?? (wsSeans ? wsSeans.measuredPeakMt ?? null : null)}
            dutyTemsilYuzde={wsSeans ? wsSeans.dutyTemsilYuzde ?? null : null}
            odakDozMt={wsSeans ? wsSeans.odakDozMt ?? null : null}
            odakBobinSayisi={wsSeans ? wsSeans.odakBobinSayisi ?? null : null}
            bobinFrekanslari={coils.filter((c) => c.running).map((c) => c.frequencyHz)}
            baslatmaTuru={seansKarti.baslatmaTuru ?? null}
            onStop={stopSession}
            onEmergencyStop={emergencyStop}
            loading={sessionStopping}
            stopping={stopping}
            stale={telemetryStale}
            acilDurdurRef={kartAcilDurdurRef}
          />
          <KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />
        </View>
      ) : null}
      {/* Connection status row */}
      <View style={styles.statusRow}>
        {/* INC-A-5 (UX-101): bağlantı yokken ağ geçidinin durumu da bilinmez — bayat "online" YEŞİL kalmaz (Donanım rozetiyle aynı). */}
        <StatusPill label={t("ana.cihazAgi")} state={baglantiYok ? "warning" : snapshot.gateway} />
        {/* ⚠️ "Sistem" (MQTT) rozeti YALNIZ ESP kuruluysa çizilir. ESP kartları söküldüğünde
            (sahip, 2026-09-11) broker çalışmaz ve rozet kalıcı sarı/kırmızı kalırdı — kurulu
            olmayan bir alt sistem için alarm, gerçek alarmları görünmez yapar. */}
        {/* Y230 (BE 3): tek kaynak backend'in ESP-etkin bilgisi — eskiden `mqtt !== devre_disi`ydi ve backend broker erişilebilir
            olunca ESP kapısız "online" yazdığı için rozet ESP kapalıyken YEŞİL yanıyordu (31.10 ölçüldü). */}
        {espEtkinMi(snapshot) && <StatusPill label="ESP / MQTT" state={snapshot.mqtt} />}
        {/* TD1: kart bağlı ama yazılımı uyumsuzsa "Donanım" YEŞİL OLMAZ (tezgâh: uyumsuz kartta yeşildi). */}
        {/* UX-101: bağlantı yokken kartın durumu BİLİNMİYOR → yeşil "Donanım ●" değil, uyarı rengi. */}
        <StatusPill label={t("ana.donanim")} state={baglantiYok ? "warning" : donanimRozetDurumu(snapshot)} />
        {/* İNTERNET — NÖTR BİLGİ, ARIZA DEĞİL. Bu cihaz internetsiz tam çalışır; internet
            yalnız UZAKTAN ERİŞİM içindir. Kırmızı rozet yerine ne kaybedildiğini söyler. */}
        {snapshot.internet === "offline" && (
          <View style={styles.internetYok}>
            <Text style={styles.internetYokText}>{t("ana.internetYok")}</Text>
          </View>
        )}
        <View style={[styles.wsBadge, !wsConnected && styles.wsBadgeOff, eslesmemisGoster && styles.wsBadgeEslesmemis]}>
          <Wifi size={12} color={eslesmemisGoster ? colors.danger : wsConnected ? "#22c55e" : "#f59e0b"} />
          <Text style={[styles.wsText, !wsConnected && styles.wsTextOff, eslesmemisGoster && styles.wsTextEslesmemis]}>
            {eslesmemisGoster ? t("ana.rozetEslesmemis") : wsConnected ? t("ana.rozetCanli") : t("ana.rozetCevrimdisi")}
          </Text>
        </View>
      </View>

      {/* BE 2d (sahip 31.10): bağlantı yokken ikinci bant ("Canlı bağlantı yok …") KALDIRILDI — kabuğun bandı aynı şeyi söylüyor
          ve eylem veriyor (dokun → bağlanma seçenekleri). */}

      {/* UX-101: bağlantı yokken ölçümler soluk + son bilinen zaman. */}
      {baglantiYok && <Text style={styles.sonBilinen}>{sonBilinen}</Text>}
      {/* Metrics */}
      <View style={baglantiYok && styles.soluk} testID="ana-olcumler">
      <ResponsiveGrid>
        <MetricCard label={t("ana.aktifFrekans")} value={`${at.frequencyHz || 0} Hz`} tone={colors.primary} />
        {/* D1.89 · B-6.27: etiket HANGİ sayının gösterildiğini söyler (ölçülen / kayıt / AI Pro duty); yoksa "—". */}
        <MetricCard label={YOGUNLUK_ETIKETI[yogunluk.tur]} value={yogunluk.deger} tone={colors.warning} />
        {/* UX-010: seans kartı çiziliyken kalan süre YALNIZ kartta (aynı sayaç) — ikinci, yuvarlanmış "30 dk" çelişmesin. */}
        {seansKarti ? null : <MetricCard label={t("ana.kalanSure")} value={t("ana.dakika", { dk: at.remainingMin || 0 })} tone={colors.success} />}
        <MetricCard label={t("ana.bagliBobin")} value={`${connectedCount} / ${coilTotal}`} tone={colors.magenta} />
      </ResponsiveGrid>
      </View>

      {/* Hero row */}
      <View style={styles.heroGrid}>
        {/* Patient card */}
        <Card style={styles.patientCard}>
          <View style={styles.cardHeader}>
            <HeartPulse color={colors.magenta} size={22} />
            <Text style={styles.cardTitle}>{profilSozlugu({ researcher: arastirmaProfili }).ozetBaslik}</Text>
          </View>
          {snapshot.patient?.name ? (
            <>
              <Text style={styles.patientName}>{snapshot.patient.name}</Text>
              <Text style={styles.body}>
                {snapshot.patient.species ?? ""} · {snapshot.patient.breed ?? ""}
              </Text>
              <Text style={styles.body}>{t("hasta.kart.sahip")}{snapshot.patient.owner ?? "—"}</Text>
            </>
          ) : (
            <Text style={styles.body}>{t("ana.aktifHastaYok")}</Text>
          )}
        </Card>

        {/* Active session card — UX-010: seans kartı üstteyken çizilmez (aynı seansın ikinci, farklı sayaçlı özeti); donanım seanssız
            çalışırken ve boşta AYNEN. */}
        {seansKarti ? null : (
        <Card style={styles.treatmentCard}>
          <View style={styles.cardHeader}>
            <Clock color={hardwareRunning ? colors.success : colors.textMuted} size={22} />
            <Text style={styles.cardTitle}>{t("ana.aktifSeans")}</Text>
            {hardwareRunning && (
              <View style={styles.activeDot} />
            )}
          </View>
          <Text style={styles.patientName}>
            {at.isActive
              ? (modEtiketi(t, at.mode) || t("ana.aktifSeans"))
              : hardwareRunning
                ? t("ana.donanimCalisiyor")
                : baglantiYok
                  ? t("ana.cihazaBagliDegil")
                  : t("ana.sistemHazir")}
          </Text>
          {hardwareRunning ? (
            <Text style={styles.body}>
              {at.isActive
                ? t("ana.calisanBobinKalan", { count: runningCount, kalan: at.remainingMin })
                : t("ana.calisanBobinDisi", { count: runningCount })}
            </Text>
          ) : (
            <Text style={styles.body}>{baglantiYok ? t("ana.onceBaglanin") : t("ana.kontrolPanelinden")}</Text>
          )}
        </Card>
        )}
      </View>

      {/* GI3 GB-B4 · Y330 deseni: ACİL DURDUR aşağı kaydırırken görünür alanda KALIR (yapışkan, web). Eskiden "Aktif Seans" kartının
          İÇİNDEYDİ: yapışkan stil yoktu, olsa da sticky kartın kutusundan çıkamazdı → bobin ızgarasına inince ekranda durdurma kalmıyordu
          (kayan düğme A-51 ile gizli). Artık ekran kabının DOĞRUDAN çocuğu (yeni düğme YOK; aynı koşul, aynı `emergencyStop`). */}
      {hardwareRunning ? (
        <>
          {/* F-1 a11y: ekran-okuyucu için rol+etiket+ipucu (WCAG 4.1.2). Çift-tık koruması BİLEREK YOK —
              acil-durdurma her dokunuşta anında ateşlenmeli (panik çift-dokunuş yutulmamalı). */}
          <TouchableOpacity
            ref={acilDurdurRef}
            style={[styles.emergencyBtn, YAPISKAN_ACIL_DURDUR]}
            onPress={emergencyStop}
            // TESTID-G8: öğretici (G8) ve ekran taraması hedefleri ADA değil kalıcı kimliğe bağlanır.
            testID="ana-acil-durdur"
            accessibilityRole="button"
            accessibilityLabel={kritikMetin("guvenlik.acilDurdur.erisimEtiketi")}
            accessibilityHint={kritikMetin("guvenlik.acilDurdur.erisimIpucu")}
          >
            <Text style={styles.emergencyBtnText}>{kritikMetin("guvenlik.acilDurdur.dugme")}</Text>
          </TouchableOpacity>
          {/* D1.E02 · A-51: düğme ÇİZİLDİĞİ ve (UX-098) GÖRÜNÜR ALANDA olduğu sürece kayan ACİL DURDUR gizlenir (aynı koşulun içinde). */}
          <KendiDurdurmaIsareti hedef={acilDurdurRef} />
        </>
      ) : null}

      {/* Coil grid */}
      <View style={styles.sectionHeader}>
        <RadioTower color={colors.primary} size={20} />
        <Text style={styles.sectionTitle}>{t("ana.bobinDurumlari")}</Text>
        <Text style={styles.sectionBadge}>{t("ana.bagliSayisi", { bagli: connectedCount, toplam: coilTotal })}</Text>
      </View>
      {coils.length === 0 ? (
        <Text style={styles.coilEmptyText}>{t("ana.bobinVerisiBekleniyor")}</Text>
      ) : (
        <View style={baglantiYok && styles.soluk}>
          <ResponsiveGrid minItemWidth={280}>
            {coils.map((coil) => (
              <CoilCard key={coil.id} coil={bobinKartiVerisi(coil)} />
            ))}
          </ResponsiveGrid>
        </View>
      )}
      {/* Y306 (madde 6): MLX alanı bobin kartında değil — AYRI kabin sensörü kartı. */}
      <KabinSensoruKarti />

      {/* Bottom row: Notifications + System Info + Gateway */}
      <View style={styles.bottomGrid}>
        <View style={styles.bottomLeft}>
          {/* [S4 adım 3] 8 → 4: kompakt liste artık kaydırılmıyor, kart Dashboard'u uzatmasın.
              Tam listeye üst bardaki zil ikonundan ulaşılır. */}
          <NotificationCenter maxVisible={4} compact />
        </View>
        <View style={styles.bottomRight}>
          <SystemInfoPanel />
          <GatewayStatusPanel />
        </View>
      </View>

      <ObservationNotesModal
        visible={gozlem !== null && runningCount === 0 && snapshot.estopMandali?.aktif !== true}
        session={gozlem}
        onClose={gozlemKapat}
        numune={arastirmaProfili}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // UX-101: bağlantı yokken eski değerler soluk + son bilinen zaman satırı.
  soluk: { opacity: 0.45 },
  // UX-098 / UX-010: üstteki seans kartının kabı (hasta satırı + kart).
  // G5b-1a gerçek ekran (23-12): SessionProgressCard etkin seansta TÜM kartı nabızla 1,08'e büyütür (merkezden, her yönde ~%4 — telefonda
  // ~15 px) → arada 4 px varken hasta adı kartın altında yarı kesikti, kartın altı durum rozetlerine biniyordu. Ara + alt boşluk taşmadan geniş.
  seansKartiKap: { gap: spacing.xl, paddingBottom: spacing.lg },
  seansHasta: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  sonBilinen: { color: colors.warning, fontSize: typography.small, fontWeight: "700" },
  internetYok: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: "rgba(148,163,184,0.08)",
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.28)",
    justifyContent: "center",
  },
  internetYokText: { color: "#94a3b8", fontSize: typography.caption, fontWeight: "600" },
  container: {
    padding: spacing.md,
    gap: spacing.md,
    // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı veriyor (mobil rs(160)+güvenli
    // alan / masaüstü rs(84)); ekranın kendi dolgusu üstüne binip ~200 px ölü alan bırakıyordu.
    width: "100%",
    maxWidth: layoutMax.genis,
    alignSelf: "center",
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    alignItems: "center",
  },
  wsBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#052e16",
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#16a34a",
  },
  wsBadgeOff: { backgroundColor: "#1c1917", borderColor: "#78350f" },
  wsText: { color: "#22c55e", fontSize: rf(11), fontWeight: "700" },
  wsTextOff: { color: "#f59e0b" },
  wsBadgeEslesmemis: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
  // INC-G1-11: kırmızı metin dangerSoft zeminde ≈ 3,7:1 (AA altı) → açık metin (öteki dangerSoft bantları gibi); kırmızılık zemin + kenarda.
  wsTextEslesmemis: { color: colors.text },

  heroGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  // [S2 adım 5 / ekranA-2] `minWidth` + `flex` birleşimi Yoga'da kartı kaptan TAŞIRIYORDU
  // (flexShrink varsayılanı 0). 768 px tablette kart-içi ACİL DURDUR düğmesinin sağ kenarı
  // kırpılıyordu. flexBasis sarma kararını verir, flexShrink kaba sığdırır.
  patientCard: { flexGrow: 1, flexShrink: 1, flexBasis: rs(280), minWidth: 0, gap: spacing.md },
  treatmentCard: { flexGrow: 1.4, flexShrink: 1, flexBasis: rs(280), minWidth: 0, gap: spacing.md },

  cardHeader: { alignItems: "center", flexDirection: "row", gap: spacing.sm },
  cardTitle: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800", flex: 1 },
  activeDot: {
    width: rs(10), height: rs(10), borderRadius: 5, backgroundColor: "#22c55e",
    shadowColor: "#22c55e", shadowOpacity: 0.8, shadowRadius: 4,
  },
  patientName: { color: colors.text, fontSize: rf(22), fontWeight: "800" },
  body: { color: colors.textMuted, fontSize: typography.body },

  emergencyBtn: {
    backgroundColor: "#7f1d1d",
    borderRadius: 10,
    padding: spacing.md,
    alignItems: "center",
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: "#ef4444",
  },
  emergencyBtnText: { color: "#fff", fontWeight: "800", fontSize: typography.small },

  sectionHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.sm,
  },
  sectionTitle: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800", flex: 1 },
  sectionBadge: {
    color: colors.textMuted,
    fontSize: typography.small,
    fontWeight: "600",
    backgroundColor: "#1e293b",
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: 10,
  },

  bottomGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  bottomLeft: { flex: 2, minWidth: rs(260) },
  bottomRight: { flex: 1, minWidth: rs(220), gap: spacing.md },
  coilEmptyText: { color: colors.textMuted, fontSize: typography.small, textAlign: "center", paddingVertical: spacing.lg },
});
