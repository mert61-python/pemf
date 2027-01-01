// Author: mertaygn, cglrgrkn
/**
 * ControlScreen — Tam Tedavi Kontrol Ekranı
 *
 * Python unified_control_window.py'nin React karşılığı.
 * Sekmeler: Otomatik Mod | Manuel Mod | AI Pro
 */
import { useState, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useOperator } from "@/context/OperatorContext";
import { Pressable, StyleSheet, Text, TouchableOpacity, View, type ViewStyle } from "react-native";
import {
  BookOpen, ChevronDown, ChevronRight, CircleCheck, Focus, History, Pencil, Play, RefreshCw, SlidersHorizontal, SlidersVertical, Star, TriangleAlert,
} from "lucide-react-native";
import { colors, radius, YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";
import { columnRule, type Design } from "@/theme/design";
import { COMPACT_CONTENT } from "@/theme/layout";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { markScreenChange, screenJustChanged, useTapGuard, windowJustClosed } from "@/hooks/useTapGuard";
import { Button } from "@/components/ui/Button";
import { CabinDrawing } from "@/components/ui/CabinDrawing";
import { CloseButton } from "@/components/ui/CloseButton";
import { CoilPicker } from "@/components/ui/CoilPicker";
import { List } from "@/components/ui/ListRow";
import { LockReason } from "@/components/ui/LockReason";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel, Section } from "@/components/ui/Panel";
import { StopLabel } from "@/components/ui/StopLabel";
import { StopSquare } from "@/components/ui/StopSquare";
import { Tabs } from "@/components/ui/Tabs";
import { TextField } from "@/components/ui/TextField";
import { InfoLine } from "@/components/ui/InfoLine";
import { sessionStopStyles } from "@/screens/sessionStopStyles";
import { emitToast } from "@/services/toastBridge";
import { announce } from "@/utils/announce";
import { QuickPatient } from "@/components/domain/QuickPatient";
import type { ActiveTreatment, BaslatmaTuru } from "@/types/domain";
import { useLiveData } from "@/context/LiveDataContext";
import { useEndedSessionRecord, wasCompleted, wasCutShort } from "@/hooks/useEndedSessionRecord";
import { useSessionAdoption } from "@/hooks/useSessionAdoption";
import { useShownSessionTime } from "@/hooks/useShownSessionTime";
import { useSessionControl, type BobinParametresi } from "@/hooks/useSessionControl";
import { useStopPress } from "@/hooks/useStopPress";
import { useUntouchedValues } from "@/hooks/useUntouchedValues";
import { useUnpaired } from "@/hooks/useUnpaired";
import { useResponsive } from "@/hooks/useResponsive";
import { eslesmeRehberiniAc } from "@/services/pairingState";
import { baskaSeansMi, bayatAdSuz, durdurulanSeans, SEANS_ADI_YOK, seansAdiIlerlet, useGozlemNotuGosterilebilir } from "@/hooks/useObsNoteEdge";
import { InterruptedSessionNotice } from "@/components/domain/InterruptedSessionNotice";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { CoilColumnsHeader, CoilParameterPanel, type BobinPanelDegerleri, type CoilRecord, type CoilRowLayout } from "@/components/domain/CoilParameterPanel";
import { CoilTable } from "@/components/domain/CoilTable";
import { SessionSummaryPanel } from "@/components/domain/SessionSummaryPanel";
import { apiPost, platformAlert } from "@/services/apiClient";
import { durdurmaOnaylandi, type DurdurmaYaniti } from "@/services/stopConfirm";
import { clampTherapyParams } from "@/services/therapyLimits";
import { useAppNav, type OneriSatiri, type OtomatikAlan, type OtomatikDoz } from "@/context/AppNavContext";
import { kontrolHafizasinaYaz } from "@/utils/controlMemory";
import { useAuth } from "@/context/AuthContext";
import { AiProPanel } from "@/components/domain/AiProPanel";
import { modelleriAl } from "@/components/domain/aiProProfiles";
import { useLargeText } from "@/hooks/useLargeText";
import { useLock } from "@/hooks/useLock";
import { aiProAsk } from "@/utils/lockReason";
import { useUserMode, type UserMode } from "@/context/UserModeContext";
import { sessionPerson, sessionPersonLine } from "@/utils/reportIdentity";
import { EFieldBar } from "@/components/domain/EFieldBar";
import { FieldMapCard } from "@/components/domain/FieldMapCard";
import { ModulPaneli, ModulePicker } from "@/components/domain/ModulePicker";
import { PatientGate } from "@/components/domain/PatientGate";
import { PatientPickerOutlet } from "@/components/domain/PatientPickerOutlet";
import { ObservationNotesModal } from "@/components/domain/ObservationNotesModal";
import { kipOzeti, DriveModePicker } from "@/components/domain/DriveModePicker";
import { useSavedSettings } from "@/components/domain/SavedSetting";
import { bobinListesi, type Sablon } from "@/services/sessionPlans";
import { gorunurBobinler, espEtkinMi, espSlotuGorunur, STM_BOBIN_SAYISI, stmBobiniMi, tumSlotIdleri } from "@/services/coilVisibility";
import { KendiDurdurmaIsareti } from "@/components/ui/OwnStopControl";
import { useMiddleStopNeeded } from "@/components/ui/MenuStopBar";
import { PinnedStop, useStopPinned } from "@/components/ui/PinnedStop";
import { akimOlcumuAcik } from "@/utils/fieldRead";
import { aiProSeansiMi, hedefEtiketi } from "@/utils/sessionValueTag";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { kritikMetin, useKritikDil } from "@/i18n/critical";
import { CabinSensorCard } from "@/components/domain/CabinSensorCard";
import { NoticePermitCard } from "@/components/notice/NoticePermitCard";
import { adVeSahip, sahipYazisi } from "@/utils/patientIdentity";
import { useHeldSpace } from "@/hooks/useHeldSpace";
import { liveSessionPatient, sessionCardValues } from "@/utils/liveSession";
import { cabinContent } from "@/utils/cabinContent";
import { speciesLabel } from "@/utils/species";
import { bobinOlcumAlanlari } from "@/utils/cabinSensor";
import { decimalText, frequencyRangeNotice, readNumber, sessionMinutes } from "@/utils/driveInputs";
import { estopTeyitsizMi, useStopProofWait, useYerelTeyitsiz } from "@/services/estopReasons";
import { sessionUnverified, stoppedByLatch } from "@/utils/sessionFreshness";
import { seansSureMetni } from "@/utils/sessionRow";
import { boardMissingReason, latchNotice, startLockReason } from "@/services/latchNotice";

// ─── Tab types ────────────────────────────────────────────────────────────────
// TESTID-G7-G6: kimlik `kontrol-sekme-<anahtar>`. "sablon": SHP-24 Kayıtlı ayarım.
type TabKey = "automatic" | "manual" | "aipro" | "sablon";
/** KT1b (Y402): okunan bobin değeri — süre her zaman dolu (toplu kaynakta üst satırın süresi). */
type BobinOkumasi = BobinParametresi & { durationMinutes: number };

/**
 * ⚠️ "AI MODU" SEKMESİ KALDIRILDI (sahip kararı 2026-09-12):
 * "ai modu ve otomatik mod temelde aynı prensiple çalışıyor. otomatik mod kalsın bence
 *  diğerini silelim. literatürden öneriyi atsın. kullanıcı isterse parametre güncelleyebilsin."
 *
 * ÖLÇÜLDÜ — SAHİP HAKLIYDI: iki sekme de AYNI uca gidiyordu (`/hardware/auto_preset`,
 * gövde `{target_condition}`) ve aynı kaynağı raporluyordu (`literature_exact`). Tek fark,
 * AI Modu'nun sonucu SALT-OKUNUR bir kartta gösterip fazladan bir "Analiz Başlat" tıklaması
 * istemesiydi; Otomatik ise aynı öneriyi DÜZENLENEBİLİR alanlara yazıyor.
 *
 * Yani sahibin istediği üç şeyin üçü de Otomatik'te ZATEN vardı:
 *   · literatürden öneri  → hedefe tıklayınca `applyAutoPreset()` çeker
 *   · kullanıcı parametreyi güncelleyebilsin → alanlar `ParamField` (düzenlenebilir)
 *   · doz kaynağı görünür → "📖 Literatür protokolü uygulandı" / wellness uyarısı
 *
 * ⚠️ AI PRO AYRI KALIR: o, kameradan organ lokalizasyonu yapan ve bobin başına doz üreten
 * KAPALI-DÖNGÜ sistemdir — `auto_preset` ile hiçbir ortak yolu yoktur.
 */

// ─── Target conditions ─────────────────────────────────────────────────────
/** UX-014: sunucunun (`hybrid_recommender.CLINICAL_PROTOCOLS.evidence`) bildirdiği kanıt düzeyleri — başka değer YAZILMAZ (uydurulmaz). */
type KanitDuzeyi = "high" | "medium" | "low";
/** Başlatma yollarının okuduğu sayı alanları (`readParams`). */
type ParamAlani = "freq" | "duty" | "phase" | "intensity";
const KANIT_DUZEYLERI: ReadonlySet<unknown> = new Set<KanitDuzeyi>(["high", "medium", "low"]);

/** INC-B-46 (5): ekran üstü iletide kayıtlı ayar adının en çok harfi (360 dp telefonda 4 satıra sığsın; tam ad satırda). */
const ILETI_AD_SINIRI = 20;
/** Hazır ayar'ın CİHAZA giden alanları ("Yoğunluk (kayıt)" yalnız kayda yazılır). */
const CIHAZ_ALANLARI: readonly OtomatikAlan[] = ["freq", "duty", "duration"];
/** İçerik eni bundan azsa telefon dardır (320 px sınıfı). */
const NARROW_PHONE = 330;
/** Sunucunun "literatürde karşılığı yok, genel doz" kaynağı. */
const GENEL_DOZ = "default_wellness";

const AUTO_TARGETS = [
  "Doku İyileşmesi", "Eklem Ağrısı", "Kas Spazmı",
  "Kırık İyileşmesi", "Enflamasyon Azaltma", "Sinir Rejenerasyonu",
  "Bağ Dokusu Tamiri", "Ödem Azaltma",
];

// Hedef çipinin GÖRÜNEN adı `hedefEtiketi` (utils/sessionValueTag.ts): `AUTO_TARGETS` değeri (TR) seansa / literatür aramasına GİDER → DEĞİŞMEZ.

// ─── Component ────────────────────────────────────────────────────────────────
export function ControlScreen() {
  useKritikDil(); // ACİL DURDUR yazıları (kritikMetin) dil değişince yeniden çizilir; çeviri sisteminden BAĞIMSIZ
  const { t } = useTranslation();
  const design = useDesign();
  const large = useLargeText() && design.phone;
  const styles = useDesignStyles(createStyles);
  const { contentWidth, height: pencereBoyu, isLandscapePhone } = useResponsive();
  const { snapshot, telemetryStale, wsConnected, haveRealData, donanimBelirsiz, tanitimAcik, aiVisionFresh } = useLiveData();
  // UX-101: bağlantı yokken Başlat PASİF + "önce bağlanın" (eskiden etkin görünüyordu). ACİL DURDUR her zaman etkin. Bağlantı her
  // çizimde bağlamdan okunur (geç gelen veri: bağlantı gelince düğmeler yeniden etkin).
  const baglantiYok = wsConnected === false;
  const eslesmemis = useUnpaired(); // DA-13: eşleştirilmemiş telefonda neden ve düğme ("önce bağlanın" ne yapılacağını söylemez)
  // D1.89: WS'teki AKTİF seans (ölçülen yoğunluk + AI Pro duty temsili bunun alanlarıdır). Etkin değilse null.
  const wsSeans = snapshot.activeTreatment?.isActive === true ? snapshot.activeTreatment : null;
  const { selectedPatient, kontrolHafizasi } = useAppNav();
  const { session } = useAuth();
  const { operatorEmail, active: etkinHekim } = useOperator();
  const {
    isActive, treatment, elapsedSec, remainingSec,
    // `error` state'i YERİNE `lastError()`: state, onu tetikleyen `await startSession(...)`
    // satırının hemen ardından bu render'ın closure'ında HENÜZ güncel değildi → uyarı kutusu
    // bir ÖNCEKİ hatayı (ilk denemede de null) gösteriyordu.
    loading, starting, sessionStopping, stopping, lastError, startSession, stopSession, emergencyStop, durdurmaTeyitsiz,
    dbSessionId, seansNesli, benimse,
  } = useSessionControl();
  /** UX-023 gizle mantığı: "TÜM BOBİNLERİ ACİL DURDUR" görünür alandayken sayılır (kayan çubuk yalnız o zaman gizlenir); yuvadayken hep görünür (C15). */
  const tumAcilDurdurRef = useRef<View>(null);
  const stopAllPress = useStopPress(emergencyStop, true, tumAcilDurdurRef, true);
  const stopPinned = useStopPinned();

  // Y212 · S-D67.11 (sahip): açılıştan SONRA başka istemcide / AI Pro'da başlatılan seans (WS'te seans YOK → VAR geçişi) kart
  // boştayken BENİMSENİR. Açılıştaki durum `/session/active`ten gelir (geçiş sayılmaz); yerel başlatma / durdurma / ACİL DURDUR
  // sürerken benimsenmez (geç gelen tik durdurulan seansı geri getirmesin). Durdur / ACİL DURDUR yolları AYNI. Kural Ana Ekran'la ORTAK.
  // INC-B-38 (1): `baslatilanAd` = bu ekrandan başlatılan seansın hayvanı (canlı durum gelene dek seansın adı budur, aşağıda).
  const [baslatilanAd, setBaslatilanAd] = useState("");
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => { closed.current = true; };
  }, []);
  const canliHasta = liveSessionPatient(snapshot);
  const canliHastaAdi = canliHasta.name;
  const seansiBenimse = useCallback((ws: ActiveTreatment) => {
    setBaslatilanAd(""); // DA-01: izlenen başka seanstır — bu ekrandan başlatılanın adı ona taşınmaz
    benimse(ws);
  }, [benimse]);
  useSessionAdoption({
    wsSeans, hastaAdi: canliHastaAdi, baslatilanAd, isActive, seansNesli, mesgul: loading || stopping, benimse: seansiBenimse,
  });

  // AP-B1 (S-AP.1): son sekme Kontrol belleğinden — AI Pro seansı sürerken Sensörler'e gidip dönen kullanıcı AI Pro sekmesine döner
  // (eskiden ekran sökülüp "Manuel" ile açılıyordu). Bellek yoksa (sağlayıcısız çizim) eskisi gibi "Manuel".
  // UX-005: bellek varken (uygulama) ilk açılış "Hazır ayar (literatür)" — son kullanılan sekme AYNEN geri gelir; sağlayıcısız eski çizimler Manuel.
  // DA-12 (INC-M-3 (1)): araştırmada menü adı "Deney" → ilk açılış AI Pro. Belleğe yalnız SEÇİLEN sekme yazılır: varsayılan yazılsaydı
  // veteriner profilinde açılan "Hazır ayar", araştırmaya geçince seçilmiş sekme sanılırdı.
  const { userMode } = useUserMode();
  const deney = userMode === "researcher"; // Y861: araştırmada bu ekranın işi «deney», seans değil
  /** DS-07: seans kaydına yazılacak ad (hayvan sahibinde boş) — Başlat'ın yanında yazar, seansla ve AI Pro onayıyla gider. */
  const seansiYapan = sessionPerson(userMode, session?.profile, etkinHekim);
  // AI Pro hedef modelleri PROFİLE göre — tek kaynak `aiProProfiles.MODELLER_PROFILE_GORE`
  // (sahip kararı #13: kedi araştırmacıda, fantom/petri veterinerde HİÇ görünmez).
  // ⚠️ Bazı testler `useUserMode`u yalnız `{ userMode }` ile mock'lar; liste bilinmeyen profilde
  // kediye düşer → ESKİ veteriner davranışı korunur.
  const aiProModelleri = modelleriAl(userMode);
  // Y839: hedeflerinin HEPSİ kapalıysa AI Pro sekmesi kilitlidir (biri açıksa kilit o hedefin kartındadır). Süren iş kilide bağlanmaz: seans
  // varken, hazırlık sürerken (görüntüsü geliyorsa başka cihazdan başlatılmıştır) ya da canlı durum henüz gelmemişken sekme açılır. Açık sekme
  // sonradan gelen kilitle SÖKÜLMEZ (içinde Durdur var);
  // içindeki Başlat kilitlenir.
  const lockOf = useLock();
  const aiProKilitleri = aiProModelleri.map((m) => lockOf(aiProAsk(m)));
  const aiProKilidi = aiProKilitleri.every(Boolean) ? aiProKilitleri[0] : null;
  const aiProSurebilir = () => wsSeans !== null || aiVisionFresh || !haveRealData || !!kontrolHafizasi?.current.aiPro?.suren;
  const [istenenSekme] = useState<TabKey>(() =>
    kontrolHafizasi ? kontrolHafizasi.current.sekme ?? (userMode === "researcher" ? "aipro" : "automatic") : "manual");
  const [kapaliIstek] = useState(() => (istenenSekme === "aipro" && !aiProSurebilir() ? aiProKilidi : null));
  const [activeTab, setActiveTab] = useState<TabKey>(kapaliIstek ? "automatic" : istenenSekme);
  useEffect(() => {
    if (!kapaliIstek || kontrolHafizasi?.current.sekme !== "aipro") return; // araştırmanın varsayılan sekmesi istenmiş sayılmaz: sessiz
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "automatic");
    kapaliIstek.explain();
  }, [kapaliIstek, kontrolHafizasi]);
  const sekmeSec = (sekme: TabKey) => {
    if (sekme === "aipro" && aiProKilidi && activeTab !== "aipro" && !aiProSurebilir()) return aiProKilidi.explain();
    setActiveTab(sekme);
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", sekme);
  };
  /** Hasta listesinden seçime çift basışın ikincisi, liste kapanınca sekmeye düşer: işlenmez. */
  const pressTab = (tab: TabKey) => { if (!windowJustClosed()) sekmeSec(tab); };
  const seansKilidi = lockOf({ module: "seans", permission: "session.start" }); // yalnız başlatan düğmelerde; Durdur ve Uygula'da değil
  // UX-031: hasta seçmeden Başlat'a basıldı → hızlı seçim paneli (seçilince / kapatılınca kalkar).
  const [hastaIstendi, setHastaIstendi] = useState(false);
  // GA (istem 53) B3: seçili geliştirici modülü (null = PEMF cihazı); bir anda TEK modül — seçiliyken sekmeler yerine modül paneli.
  const [etkinModul, setEtkinModul] = useState<string | null>(null);

  // ── Otomatik Mod state ─────────────────────────────────────────────────
  // INC-B-40 (1) (Y701 · Y469 "hasta seçimi değerleri silmemeli"): hedef + doz + kaynak satırı Kontrol belleğinden (Manuel'in eşi).
  const [otoBellek] = useState(() => kontrolHafizasi?.current.otomatik);
  // DA-07 (Y771 · K-b59): ilk açılışta hedef SEÇİLİ DEĞİL ("") ve doz boş — seçilmemiş bir doz (eskiden "Doku İyileşmesi · 50 Hz / %25 / 20 dk")
  // ne ekranda durur ne başlatılır; doz yalnız dokunulan hedeften (ya da o hedef için elle) gelir.
  const [autoTarget, setAutoTarget] = useState(otoBellek?.hedef ?? "");
  const [autoFreq, setAutoFreq] = useState(otoBellek?.freq ?? "");
  const [autoDuty, setAutoDuty] = useState(otoBellek?.duty ?? "");
  const [autoDuration, setAutoDuration] = useState(otoBellek?.duration ?? "");
  const [autoIntensity, setAutoIntensity] = useState(otoBellek?.intensity ?? "1.0");
  const [autoLoading, setAutoLoading] = useState(otoBellek?.bekliyor ?? false); // yarım kalan istek dönüşte yinelenir (aşağıda)
  // auto_preset yanıtındaki "source": "literature_exact" | "default_wellness" (denetim #01 rozeti).
  const [autoKaynak, setAutoKaynak] = useState<string | null>(otoBellek?.kaynak ?? null);
  const [autoKanit, setAutoKanit] = useState<KanitDuzeyi | null>(otoBellek?.kanit ?? null);
  /** INC-B-40 (2): UÇUŞTAKİ öneri için korunan alanlar (istek yola çıktıktan sonra elle yazılanlar) — geç gelen öneri yalnız bunları ezmez. */
  const [elleAlanlar, setElleAlanlar] = useState<readonly OtomatikAlan[]>(otoBellek?.elle ?? []);
  const elleAlanlarRef = useRef<ReadonlySet<OtomatikAlan>>(new Set(elleAlanlar));
  /** DA-03 (INC-B-46 (1) · INC-B-48 (3)): alanlarda DURAN dozun künyesi; öneri alınamazsa seçim buna döner. Ref, uçuştaki yanıt içindir. */
  const [doz, setDoz] = useState<OtomatikDoz>(
    () => otoBellek?.doz ?? { hedef: autoTarget, elle: [], eksik: false, genel: false, yogunluk: autoIntensity },
  );
  const dozRef = useRef(doz);
  const dozYaz = useCallback((d: OtomatikDoz) => {
    dozRef.current = d;
    setDoz(d);
  }, []);
  /** INC-B-46 (1): önerisi alınamayan hedefin satırı; yeni istekte kalkar. DA-04: ekrandan çıkıp dönünce durur. */
  const [oneriSatiri, setOneriSatiri] = useState<OneriSatiri | null>(otoBellek?.satir ?? null);
  /** DA-04: hedef elle dozla seçildi ama cihaza giden hiçbir alan yazılmadı → alanlar başka hedefin dozu; Başlat yazılana dek bekler. */
  const elleDozBekliyor = doz.eksik && !doz.elle.some((a) => CIHAZ_ALANLARI.includes(a));
  /** DA-07: cihaza giden boş alan sessizce varsayılana (50 Hz / %25 / 20 dk) dönmez — ekranda görünmeyen dozla başlatılmaz. */
  const dozBos = [autoFreq, autoDuty, autoDuration].some((v) => v.trim() === "");
  useEffect(() => {
    kontrolHafizasinaYaz(kontrolHafizasi, "otomatik", {
      hedef: autoTarget, freq: autoFreq, duty: autoDuty, duration: autoDuration, intensity: autoIntensity,
      kaynak: autoKaynak, kanit: autoKanit, elle: [...elleAlanlar], bekliyor: autoLoading, doz, satir: oneriSatiri,
    });
  }, [kontrolHafizasi, autoTarget, autoFreq, autoDuty, autoDuration, autoIntensity, autoKaynak, autoKanit, elleAlanlar, autoLoading, doz, oneriSatiri]);

  // ── Manuel Mod state ───────────────────────────────────────────────────
  // Y469 (istem 110 R1 · tezgâh 09-12, sahip: "silinmemeli"): toplu satır, bobin seçimi ve kart değerleri Kontrol belleğinden (AP-B1:
  // oturum içi, KALICI DEĞİL, kimlik değişince silinir) — hasta seçmek için Hastalar'a gidip dönünce ekran sökülse de geri gelir.
  const [masterFreq, setMasterFreq] = useState(() => kontrolHafizasi?.current.manuel?.freq ?? "100");
  const [masterDuty, setMasterDuty] = useState(() => kontrolHafizasi?.current.manuel?.duty ?? "25");
  const [masterPhase, setMasterPhase] = useState(() => kontrolHafizasi?.current.manuel?.phase ?? "0");
  const [masterDuration, setMasterDuration] = useState(() => kontrolHafizasi?.current.manuel?.duration ?? "20");
  const [selectedCoils, setSelectedCoils] = useState<Set<number>>(
    () => new Set(kontrolHafizasi?.current.manuel?.secili ?? tumSlotIdleri())
  );
  useEffect(() => {
    kontrolHafizasinaYaz(kontrolHafizasi, "manuel", {
      freq: masterFreq, duty: masterDuty, phase: masterPhase, duration: masterDuration, secili: Array.from(selectedCoils),
    });
  }, [kontrolHafizasi, masterFreq, masterDuty, masterPhase, masterDuration, selectedCoils]);
  // KT1 (istem 89 · Y395): bobin panellerindeki frekans / duty / faz METNİ (panel her değişimde bildirir). Toplu "Başlat"
  // her bobini BUNUNLA sürer — eskiden panelleri hiç okumuyor, hepsine toplu satırı gönderiyordu (sahip: "her bir bobine
  // ayrı faz ve duty ayarlasam bile 0 faz ve 50 duty ile çalışıyor"). Ref: değer değişimi ekranı yeniden çizmesin.
  // Y469: kart değerleri de bellekten başlar ve her bildirimde belleğe yazılır (kart yeniden kurulunca `baslangic` ile geri gelir).
  const [ilkKartDegerleri] = useState(() => ({ ...kontrolHafizasi?.current.bobinKartlari }));
  const panelDegerleriRef = useRef<Record<number, BobinPanelDegerleri>>(ilkKartDegerleri);
  // DA-25: tek bobinin Başlat isteği uçuşta olan kartlar (kart sökülse de istek dönünce düşer) — bildirim izni kartı bu sırada çizilmez.
  const [ucustakiBobinler, setUcustakiBobinler] = useState<ReadonlySet<number>>(new Set());
  const bobinUcusu = useCallback((id: number, ucusta: boolean) => {
    setUcustakiBobinler((o) => new Set(ucusta ? [...o, id] : [...o].filter((x) => x !== id)));
  }, []);
  const panelDegeriniKaydet = useCallback((id: number, d: BobinPanelDegerleri) => {
    panelDegerleriRef.current[id] = d;
    kontrolHafizasinaYaz(kontrolHafizasi, "bobinKartlari", { ...panelDegerleriRef.current });
  }, [kontrolHafizasi]);
  // Kart kurulurken (ilk açılış / sekme dönüşü / hasta kapısı) SON bilinen değerini ister — yalnız kartın başlangıç durumunda okunur.
  const kartBaslangici = useCallback((id: number): BobinPanelDegerleri | undefined => panelDegerleriRef.current[id], []);

  // ── AI Mod state ───────────────────────────────────────────────────────

  // ─── Helpers ─────────────────────────────────────────────────────────────
  const toggleCoil = useCallback((id: number) => {
    if (screenJustChanged()) return; // hızlı listeden seçime çift basış bobini sessizce seçimden çıkarmasın
    setSelectedCoils((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  }, []);

  const bobinSecimEtiketi = (id: number, bagli: boolean) => t("kontrol.ekran.bobinSecimEtiketi", {
    id,
    secim: selectedCoils.has(id) ? t("kontrol.ekran.secili") : t("kontrol.ekran.seciliDegil"),
    baglanti: bagli ? t("kontrol.ekran.cevrimici") : t("kontrol.ekran.cevrimdisi"),
  });

  const patientName = selectedPatient?.name || snapshot.patient?.name || "";
  // INC-B-38 (1): seans SÜRERKEN ad SEANSIN hastasıdır (canlı durum; Ana Ekran'ın INC-A-40 kuralı) — son SEÇİLEN hasta başka hayvan olabilir
  // (benimsenen seans, seans ortasında seçim). Canlı durum gelene dek yalnız BU ekrandan başlatılan seansın adı bilinir; o da yoksa ad
  // yazılmaz ("Seans sürüyor") — seçili hasta TAHMİN edilmez.
  const seansHastaAdi = canliHastaAdi || baslatilanAd;
  // BG2: "Zeytin (Ayşe) için seans sürüyor" — sahip yalnız CANLI durumdan (ad da oradansa); bilinmiyorsa yalnız ad.
  const seansHastaGorunen = canliHastaAdi ? adVeSahip(canliHastaAdi, canliHasta.owner, userMode) : baslatilanAd;
  const isStmConnected = snapshot.stm === "online";
  const isCoilConnected = useCallback(
    (coil: { id: number; connected?: boolean }) =>
      // Faz 4 (2026-09-10): bobin 1-7 STM → bağlılık STM'in kendi durumundan gelir.
      // Slot 8 ESP (cihaz yok) → kendi `connected` alanına bakar.
      stmBobiniMi(coil.id) ? isStmConnected : Boolean(coil.connected),
    [isStmConnected]
  );

  // BG78 · Y777 (1): olmaz süre (0, eksi, boş, ondalık) seansı BAŞLATMAZ ve nedeni kutunun altında yazar; eskiden sessizce 20 dakika oluyordu.
  const masterDk = sessionMinutes(masterDuration);
  /** Bobin kartlarının varsayılan süresi: üst satırın son GEÇERLİ değeri (yazım sırasında kartlar 20 dakikaya dönmez). */
  const [kartSuresi, setKartSuresi] = useState(masterDk ?? 20);
  if (masterDk !== null && masterDk !== kartSuresi) setKartSuresi(masterDk);
  /** Başlamayan seansın nedeni pencerede de yazar: kutu, basılan düğmeden uzakta kalmış olabilir. */
  const baslatmaUyar = (neden: string, sonuc = (deney ? t("kontrol.ekran.seansBaslamadiArastirma") : t("kontrol.ekran.seansBaslamadi"))) =>
    platformAlert(t("kontrol.ekran.gecersizDeger"), `${neden} ${sonuc}`);

  /** BG67: başlatma olmadı — cihaz kilitliyse pencere kilidin nedenini ve ne yapılacağını yazar, değilse sunucunun gerekçesini. */
  const baslamadiUyar = async (yedek: string) => {
    const neden = lastError() ?? yedek;
    const kilit = await latchNotice();
    platformAlert(kilit?.title ?? t("ayarlar.sistemDurumu.hata"), kilit?.body ?? neden);
  };

  // INC-A-6: kaynak / kanıt satırı YALNIZ gösterilen değerlerin kaynağıdır — yeni hedef seçilince (yanıt gelmeden / gelmezse), değer elle
  // değişince silinir; önce gönderilen isteğin GEÇ yanıtı sonrakinin değerlerini / satırını ezmez (sıra numarası).
  const presetSiraRef = useRef(0);
  const yogunlukRef = useRef(autoIntensity); // uçuştaki yanıt SON yazılan yoğunluğu görür
  yogunlukRef.current = autoIntensity;
  const kaynakSil = useCallback(() => {
    setAutoKaynak(null);
    setAutoKanit(null);
  }, []);
  // INC-A-19 · INC-B-40 (2): geç gelen öneri elle yazılan ALANI ezmez, öteki alanları doldurur. (Eskiden sıra artıyor, yanıtın TAMAMI atılıyordu
  // → yeni hedefin adı eski hedefin dozuyla kalıyordu.)
  const elleAyarla = useCallback((alanlar: readonly OtomatikAlan[]) => {
    elleAlanlarRef.current = new Set(alanlar);
    setElleAlanlar(alanlar);
  }, []);
  const elleDegis = (alan: OtomatikAlan, yaz: (v: string) => void) => (v: string) => {
    yaz(v);
    if (autoLoading) elleAyarla([...new Set([...elleAlanlarRef.current, alan])]);
    const onceki = dozRef.current;
    const baskaHedef = onceki.hedef !== autoTarget; // yalnız öneri uçuştayken
    // GUV-2: "Yoğunluk (kayıt)" cihaza gitmez → tek başına dozun hedefini değiştirmez (öneri düşerse yazılan da geri alınır).
    if (baskaHedef && !CIHAZ_ALANLARI.includes(alan)) return;
    // INC-B-48 (3): yazılan değer SEÇİLİ hedef içindir — öneri düşerse önceki hedefin adıyla kayda geçmez.
    const taban: OtomatikDoz = baskaHedef ? { ...onceki, hedef: autoTarget, elle: [], eksik: true, genel: false } : onceki;
    const elle = [...new Set([...taban.elle, alan])];
    const hepsiElle = CIHAZ_ALANLARI.every((a) => elle.includes(a));
    dozYaz({
      hedef: taban.hedef, elle, eksik: taban.eksik && !hepsiElle, genel: taban.genel && !hepsiElle, yogunluk: alan === "intensity" ? v : autoIntensity,
    });
    // "Değerler değişmedi" ilk yazımda yanlış olur; "yazmadığınız alanlar önceki değerinde" hepsi yazılana dek doğrudur.
    setOneriSatiri((satir) => (satir?.elle && !hepsiElle ? satir : null));
    // INC-A-6: karışık değerin kaynak / kanıt satırı yazılmaz. DA-06: "literatür protokolü yok" ise durur — yazılmayan alanlar hâlâ genel doz.
    setAutoKanit(null);
    setAutoKaynak(taban.genel && !hepsiElle ? GENEL_DOZ : null);
  };
  // Hedef seçilince literatür-tabanlı parametreleri backend'den çek (auto_preset). `elle`: yalnız yarım kalan istek yinelenirken dolu.
  const applyAutoPreset = useCallback(async (target: string, elle: readonly OtomatikAlan[] = []) => {
    setAutoTarget(target);
    elleAyarla(elle);
    setAutoLoading(true);
    kaynakSil();
    setOneriSatiri(null);
    const sira = ++presetSiraRef.current;
    const rec = await apiPost<any>("/hardware/auto_preset", { target_condition: target }, null); // hata kollarında null döner (reddetmez)
    if (sira !== presetSiraRef.current) return; // INC-A-6: eski isteğin geç yanıtı
    setAutoLoading(false);
    const korunan = elleAlanlarRef.current;
    const p = rec?.parameters;
    if (p?.freq == null || p.duty == null || p.duration == null) {
      // INC-B-46 (1): öneri alınamadı (ağ / 8 sn / 5xx / dozsuz yanıt) → alanlar önceki hedefin dozunda kaldı, seçim de ONA döner: yeni hedefin
      // adı eski dozla başlatılmaz. Bu hedef için elle değer yazıldıysa dozun hedefi artık budur → seçim kalır (INC-B-48 (3)). DA-03: künye
      // değişmediği için "yazmadığınız alanlar önceki değerinde" bilgisi yeniden denemede de kaybolmaz.
      const d = dozRef.current;
      setAutoTarget(d.hedef);
      if (d.hedef !== target) setAutoIntensity(d.yogunluk);
      setOneriSatiri({ hedef: target, elle: d.eksik || (d.hedef === target && korunan.size > 0) });
      setAutoKaynak(d.genel ? GENEL_DOZ : null); // DA-06: dönülen dozun uyarısı da döner (kaynak / kanıt bilgisi INC-A-6 gereği dönmez)
      return;
    }
    if (!korunan.has("freq")) setAutoFreq(String(p.freq));
    if (!korunan.has("duty")) setAutoDuty(String(p.duty));
    if (!korunan.has("duration")) setAutoDuration(String(Math.round(p.duration)));
    const yeniYogunluk = p.intensity != null && !korunan.has("intensity") ? String(p.intensity) : yogunlukRef.current;
    setAutoIntensity(yeniYogunluk);
    const genel = p.source === GENEL_DOZ && !CIHAZ_ALANLARI.every((a) => korunan.has(a));
    dozYaz({ hedef: target, elle: [...korunan], eksik: false, genel, yogunluk: yeniYogunluk });
    if (korunan.size > 0) {
      // INC-A-6: karışık (elle + öneri) değerin kaynak / kanıt satırı yazılmaz. INC-D-75 (7): "literatürde karşılığı yok" uyarısı ise
      // kaybolmaz — öteki alanlar genel dozu aldı.
      if (genel) setAutoKaynak(GENEL_DOZ);
      return;
    }
    // Denetim 2026-08-28 #01: literatürde karşılığı olmayan hedef SESSİZCE genel wellness
    // dozuna düşüyordu — ekranda hiçbir fark yoktu, vet hedefe özel doz aldığını sanıyordu.
    setAutoKaynak(typeof p.source === "string" ? p.source : null);
    // UX-014: kanıt düzeyi YALNIZ sunucu verirse (bilinen değer) — uydurulmaz.
    setAutoKanit(KANIT_DUZEYLERI.has(p.evidence) ? p.evidence : null);
  }, [kaynakSil, elleAyarla, dozYaz]);
  const oneriMetni = ({ hedef: ham, elle }: OneriSatiri): string => {
    const hedef = hedefEtiketi(t, ham);
    if (autoTarget === "") return t("kontrol.ekran.oneriAlinamadiIlk", { hedef });
    const secili = hedefEtiketi(t, autoTarget);
    if (dozBos) return t("kontrol.ekran.oneriAlinamadiBos", { hedef, secili });
    if (!elle) return t("kontrol.ekran.oneriAlinamadi", { hedef, secili });
    if (ham !== autoTarget) return t("kontrol.ekran.oneriAlinamadiSeciliElle", { hedef, secili });
    return elleDozBekliyor ? (deney ? t("kontrol.ekran.oneriElleBekliyorArastirma", { hedef }) : t("kontrol.ekran.oneriElleBekliyor", { hedef })) : t("kontrol.ekran.oneriAlinamadiElle", { hedef });
  };
  /** DA-04 (INC-B-49 DG-3 · K-b71): önerisi alınamayan hedef elle dozla seçilir; alanlar önceki hedefin dozunu gösterdiği için Başlat bekler. */
  const elleDozlaSec = (hedef: string) => {
    setAutoTarget(hedef);
    dozYaz({ hedef, elle: [], eksik: true, genel: false, yogunluk: autoIntensity });
    setOneriSatiri({ hedef, elle: true });
    kaynakSil();
  };
  // INC-B-40 (1), geç gelen veri: öneri uçuştayken ekrandan çıkıldıysa yanıt sökülen ekrana gelir → dönüşte aynı hedef için yeniden istenir.
  useEffect(() => {
    if (otoBellek?.bekliyor) void applyAutoPreset(otoBellek.hedef, otoBellek.elle);
  }, [otoBellek, applyAutoPreset]);

  // ─── Session start handlers ───────────────────────────────────────────────
  // YÜKSEK fix: Seçili bobinlerden bağlı OLANLARı döndür (STM 1-5 isStmConnected + ESP 6-8 coil.connected);
  // hiç seçilmemiş/hiçbiri bağlı değilse uyarıp null döner. Manuel + Auto + AI AYNI filtreyi kullansın →
  // offline bobinin seansa girip "sahte aktif tedavi" göstermesi (ve "en az bir bobin" guard eksikliği) önlenir.
  const resolveEffectiveCoils = (): number[] | null => {
    // ⚠️ D1.98 · İG-6.45: BAŞLATMA seçimi GÖRÜNÜR bobinlerle sınırlıdır (`gorunurBobinler`, tek kaynak). Varsayılan
    // seçim `{1..8}` gizli slot 8'i (ESP kapalı, cihaz yok) içeriyordu: her Başlat "Bazı bobinler çevrimdışı" diyor,
    // görünür 7 bobin seçimden çıkarılınca STM çevrimiçiyken "Bağlantı yok" yanlış tanısı veriliyordu (ölçüldü).
    // STM bobinleri daima görünür (yedek: snapshot'ta bobin listesi yoksa da). Durdurma kümesi bundan ETKİLENMEZ.
    const gorunurIdler = new Set<number>([
      ...Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => i + 1),
      ...gorunurBobinler(snapshot.coils ?? []).map((c) => c.id),
    ]);
    const requested = Array.from(selectedCoils).filter((id) => gorunurIdler.has(id));
    if (requested.length === 0) {
      platformAlert(t("ayarlar.sistemDurumu.uyari"), t("kontrol.ekran.bobinSecin"));
      return null;
    }
    // `?? []` — aynı dosyanın render'ı zaten bunu kullanıyordu; başlatma yolu guard'sızdı ve
    // `coils` alanı olmayan bir snapshot geldiğinde "Seans Başlat" ekranı çökertiyordu.
    const coilsById = new Map((snapshot.coils ?? []).map((c) => [c.id, c]));
    const effective = requested.filter((id) => isCoilConnected(coilsById.get(id) ?? { id }));
    if (effective.length === 0) {
      // Y230 (BE 3): ESP kapalıyken metin "WiFi" (ESP) demez — yalnız STM.
      platformAlert(
        t("kontrol.ekran.baglantiYok"),
        espEtkinMi(snapshot) ? t("kontrol.ekran.baglantiYokGovde") : t("kontrol.ekran.baglantiYokGovdeStm")
      );
      return null;
    }
    if (effective.length < requested.length) {
      platformAlert(t("kontrol.ekran.bazilariCevrimdisi"), t("kontrol.ekran.cevrimdisiAtlandi"));
    }
    return effective;
  };

  /** Hasta seçili değilse onay iste. Eskiden hiç kontrol yoktu: seans ve seans-sonrası gözlem
   *  notu BOŞ hasta kimliğiyle kaydediliyor, tedavi geçmişinde hiçbir hayvana bağlanamayan
   *  kayıtlar oluşuyordu (klinik izlenebilirlik + KVKK açısından da sorunlu). Akışı bloklamıyoruz
   *  (acil/demo kullanım olabilir) ama artık BİLİNÇLİ bir karar. */
  // ⚠️ 2026-08-07 (SAHİP KARARI — SERT KAPI): eskiden onay sorup "Hastasız başlat"a izin
  // veriyordu. Artık VERMİYOR: hasta seçilmeden tedavi başlamaz. Gerekçe, aşağıdaki eski
  // notun kendi tespiti — sahipsiz seans "bu tedavi hangi hayvana uygulandı?" sorusunu
  // sonradan cevaplanamaz kılıyor. Ekran zaten PatientGate ile sarılı olduğundan buraya
  // normalde HİÇ düşülmez; bu SON SAVUNMA hattıdır (ör. seçim oturum ortasında düşerse).
  const requirePatient = async (): Promise<boolean> => {
    if (selectedPatient?.id || (patientName ?? "").trim()) return true;
    // K-e28 (UX-041): araştırma profilinde kayıt "Örnek / Denek" — kapı metni profil sözlüğüyle (kritik; kapının kendisi aynı).
    const arastirma = userMode === "researcher";
    setHastaIstendi(true); // UX-031: uyarı kapanınca Başlat'ın HEMEN üstünde son kayıtlar
    platformAlert(
      arastirma ? t("kontrol.ekran.ornekSecilmedi") : t("kontrol.ekran.hastaSecilmedi"),
      arastirma ? t("kontrol.ekran.ornekSecilmediGovde") : t("kontrol.ekran.hastaSecilmediGovde")
    );
    return false;
  };

  /** Birden çok alanı oku (`readNumber`: boş → kutuda soluk yazan varsayılan); herhangi biri sayı değilse uyar ve null dön. */
  const readParams = <K extends ParamAlani>(fields: Record<K, [string, number]>): Record<K, number> | null => {
    const out = {} as Record<K, number>;
    // INC-B-40 (5) MET-5: uyarı alanın EKRANDAKİ adını söyler ("phase" değil "Faz (°)"). INC-D-75 (3): anahtar türü kapalı — adı olmayan
    // alan derlenmez ("undefined alanını kontrol edin" çıkıyordu).
    const alanAdi: Record<ParamAlani, string> = {
      freq: t("kontrol.panel.frekansHz"), duty: t("kontrol.panel.dutyYuzde"), phase: t("kontrol.panel.fazDerece"),
      intensity: t("kontrol.ekran.yogunlukKayit"),
    };
    for (const key of Object.keys(fields) as K[]) {
      const [raw, dflt] = fields[key];
      const v = readNumber(raw, dflt);
      if (v === null) {
        platformAlert(t("kontrol.ekran.gecersizDeger"), t("kontrol.ekran.gecersizDegerGovde", { raw: decimalText(raw), key: alanAdi[key] }));
        return null;
      }
      out[key] = v;
    }
    return out;
  };

  // UX-004 (+099): "Başlat'a bastım, başladı mı?" — başlatma TEYİT edilince ileti (tost; ToastProvider'a dokunulmaz, köprü çağrılır).
  const basladiIletisi = (dk: number) => {
    setBaslatilanAd(patientName);
    // INC-B-46 (4): yanıt beklenirken ekrandan çıkıldıysa seansın başladığını bu ekran görmez → "yüklendi — BAŞLAMADI" bellekten burada silinir.
    kontrolHafizasinaYaz(kontrolHafizasi, "yuklenenAyar", null);
    const message = (deney ? t("kontrol.ekran.seansBasladiArastirma", { ad: patientName, dk }) : t("kontrol.ekran.seansBasladi", { ad: patientName, dk }));
    // GK6 YENİ-9: telefonda ileti seans kartındaki Durdur / ACİL DURDUR'un üstüne biniyordu. Kart ekrandayken başladığını o gösterir, ileti
    // yalnız ekran okuyucuya söylenir. Yanıt beklenirken ekrandan çıkıldıysa kart görünmez → ileti öteki ekranda çizilir.
    if (design.phone && !closed.current) announce(message);
    else emitToast(message, "success");
  };
  // UX-004: seans sürerken Başlat'ın HEMEN üstünde "<hasta> için seans sürüyor". Hazır ayar sekmesinde yanında "Seansı durdur" (kartın Durdur'uyla
  // AYNI yol — erişim artar, azalmaz); Manuel'de Durdur zaten hemen altında (bütün bobinlere STOP turu) → ikinci, farklı davranan düğme YOK.
  const seansiYapanSatiri = seansiYapan ? <Text style={styles.quiet} testID="kontrol-seansi-yapan">{sessionPersonLine(userMode, seansiYapan)}</Text> : null;
  const hizliHastaSecimi = hastaIstendi && !selectedPatient?.id ? <QuickPatient onKapat={() => setHastaIstendi(false)} /> : null;
  // INC-B-40 (4) · INC-A-34 (VG-1): kart ve bu satır AYNI ölçütle bayatlar — bağlantı yokken / canlı veri eskiyken "sürüyor" denmez; Durdur kalır.
  // BG96: kablo çekili ya da cihaz kilitliyken de "sürüyor" denmez.
  const seansBayat = isActive && (telemetryStale || baglantiYok || sessionUnverified(snapshot, haveRealData));
  const yerelTeyitsiz = useYerelTeyitsiz();
  const coilsStopped = stoppedByLatch({ snapshot, wsConnected, telemetryStale, haveRealData }, yerelTeyitsiz);
  /** Kart durduğunu bildirmedi (sunucu teyitten önce `running: false` yayınlar): bobinlere "Hazır" denmez (GK6 YENİ-A19). */
  const stopUnconfirmed = estopTeyitsizMi(snapshot) || yerelTeyitsiz;
  const stopProof = useStopProofWait(snapshot);
  const coilStop = { stopUnconfirmed: stopUnconfirmed || stopProof === "overdue", stopPending: stopProof === "pending" }; // yalnız bobin satırlarının yazısı
  // Üst çubuktaki süreyle aynı saat; doğrulanamıyorken son doğrulanan değerde durur (BG79).
  const awaitingFirstData = wsConnected && !sessionUnverified(snapshot, haveRealData);
  const time = useShownSessionTime({ active: isActive, stale: seansBayat, awaitingFirstData, elapsedSec, remainingSec, sessionId: dbSessionId });
  // Y832: bilgisayarda seans kartı ve sol menünün altındaki çubuk yeter; kart yokken ya da durum kuşkuluyken şerit kalır.
  const middleStop = useMiddleStopNeeded(isActive && !time.frozen && donanimBelirsiz !== true && !stopUnconfirmed);
  // DA-05: bağlantı yokken ad da bayattır (o arada başka hayvanın seansı başlamış olabilir) → ad yazılmaz.
  const suruyorMetni = coilsStopped ? kritikMetin("guvenlik.acilDurdur.durduruldu") : seansBayat
    ? (seansHastaAdi && !baglantiYok ? (deney ? t("kontrol.ekran.seansSuruyorBayatArastirma", { ad: seansHastaGorunen }) : t("kontrol.ekran.seansSuruyorBayat", { ad: seansHastaGorunen })) : (deney ? t("kontrol.ekran.seansSuruyorBayatAdsizArastirma") : t("kontrol.ekran.seansSuruyorBayatAdsiz")))
    : (seansHastaAdi ? (deney ? t("kontrol.ekran.seansSuruyorArastirma", { ad: seansHastaGorunen }) : t("kontrol.ekran.seansSuruyor", { ad: seansHastaGorunen })) : (deney ? t("kontrol.ekran.seansSuruyorAdsizArastirma") : t("kontrol.ekran.seansSuruyorAdsiz")));
  const seansSuruyorSatiri = (durdurlu: boolean) => (isActive ? (
    <Notice tone={seansBayat && !coilsStopped ? "warn" : "info"} text={suruyorMetni} testID="kontrol-seans-suruyor"
      action={durdurlu ? (
        <Button variant="dangerOutline" stops icon={<StopSquare />} label={sessionStopping ? t("kontrol.ekran.durduruluyor") : (deney ? t("kontrol.ekran.seansiDurdurArastirma") : t("kontrol.ekran.seansiDurdur"))}
          accessibilityLabel={deney ? t("seans.kart.durdurEtiketiArastirma") : t("seans.kart.durdurEtiketi")} onPress={() => void stopSession()} testID="kontrol-seans-suruyor-durdur" />
      ) : undefined} />
  ) : null);

  const handleStartAuto = async () => {
    if (screenJustChanged()) return;
    if (!(await requirePatient())) return;
    const effective = resolveEffectiveCoils();
    if (!effective) return;
    const raw = readParams({
      freq: [autoFreq, 50], duty: [autoDuty, 25], intensity: [autoIntensity, 1.0],
    });
    if (!raw) return;
    const dk = sessionMinutes(autoDuration);
    if (dk === null) return baslatmaUyar(t("kontrol.ekran.sureOlmaz"));
    if (raw.duty <= 0 && raw.freq !== 0) return baslatmaUyar(t("kontrol.ekran.dutySifir")); // BG87: bobin çalışmadan "seans başladı" denmez
    const { values: p, warnings } = clampTherapyParams({ freq: raw.freq, duty: raw.duty, intensity: raw.intensity, duration: dk });
    const uyarilar = [...warnings, ...new Set(effective.map((id) => frequencyRangeNotice(p.freq, id)).filter((x) => x !== null))];
    if (uyarilar.length) platformAlert(t("kontrol.ekran.parametreGuvenligi"), uyarilar.join("\n"));
    const ok = await startSession({
      patientId: selectedPatient?.id,
      patientName,
      mode: "Otomatik",
      targetCondition: autoTarget,
      frequency: p.freq,
      duty: p.duty,
      intensity: p.intensity,  // Yoğunluk (mT) — ayrı alan
      durationMinutes: p.duration,
      coilIds: effective,
      operatorEmail: operatorEmail,
      operatorName: seansiYapan,
    });
    if (!ok) await baslamadiUyar((deney ? t("kontrol.ekran.seansBaslatilamadiArastirma") : t("kontrol.ekran.seansBaslatilamadi")));
    else basladiIletisi(p.duration);
  };

  // Manuel "Toplu Uygulama" → SEANS olarak başlat (ilerleme/timer/gözlem-notu/history +
  // 409 interlock kazanır). /session/start STM+ESP'yi faz dahil sürer.
  /**
   * KT1 (istem 89 · Y395): toplu satır + her bobinin KENDİ panel değeri. Sahip: "her bir bobine ayrı faz ve duty ayarlasam bile
   * 0 faz ve 50 duty ile çalışıyor" — toplu Başlat ve "Parametreleri Uygula" panelleri HİÇ okumuyor, bütün bobinlere toplu
   * satırı gönderiyordu. Boş bobin alanı → toplu değer; geçersiz metin → uyarı, null (hiçbir şey gönderilmez). Sınır uyarıları
   * (faz 0–360, süre) TEK uyarıda toplanır. Duty / frekans sınırı EKLENMEZ (Ö.4-Y9): duty tavanını kart uygular (Y20 NACK).
   */
  /**
   * KT1b (Y402, sahip 04-12: "2 tane başlat olsun: biri toplu başlat — üstteki frekans / duty / faz / süreye göre toplu
   * uygulama; 2. başlat alttaki bobin kartlarında yazan değerlere göre aynı anda 7'sini başlatma"): `kaynak` hangi değerlerin
   * okunacağını SEÇER — "toplu": her bobin üst satırın frekans / duty / faz / SÜRESİYLE (bobin kartları OKUNMAZ) · "bobin":
   * her bobin KENDİ kartındaki frekans / duty / faz / SÜRESİYLE (KT1 yolu + süre; boş alan → üst satır). Okunan kaynakta olmaz
   * süre → uyarı, null (BG78; kart süresi de aynı kuralla). `baslatma`: false = süren seansta "Parametreleri Uygula".
   */
  const bobinDegerleriniOku = (
    ids: number[],
    kaynak: BaslatmaTuru,
    baslatma: boolean,
  ): { p: Record<string, number>; bobinler: BobinOkumasi[] } | null => {
    const uyar = (neden: string) => {
      baslatmaUyar(neden, baslatma ? undefined : t("kontrol.ekran.degisiklikUygulanmadi"));
      return null;
    };
    const raw = readParams({
      freq: [masterFreq, 100], duty: [masterDuty, 25], phase: [masterPhase, 0],
    });
    if (!raw) return null;
    const uyarilar = new Set<string>();
    const sinirla = (girdi: Parameters<typeof clampTherapyParams>[0]) => {
      const { values, warnings } = clampTherapyParams(girdi);
      warnings.forEach((w) => uyarilar.add(w));
      return values;
    };
    if (kaynak === "toplu" && masterDk === null) return uyar(t("kontrol.ekran.sureOlmaz"));
    const p = sinirla({ freq: raw.freq, duty: raw.duty, phase: raw.phase, duration: kartSuresi });
    const bobinler: BobinOkumasi[] = [];
    for (const id of ids) {
      const pd = kaynak === "bobin" ? panelDegerleriRef.current[id] : undefined;
      const b = pd
        ? readParams({ freq: [pd.freq, p.freq], duty: [pd.duty, p.duty], phase: [pd.phase, p.phase] })
        : { freq: p.freq, duty: p.duty, phase: p.phase };
      if (!b) return null;
      let dk = p.duration;
      if (kaynak === "bobin") {
        const okunan = sessionMinutes(pd?.duration.trim() ? pd.duration : masterDuration);
        if (okunan === null) return uyar(t("kontrol.ekran.sureOlmazBobin", { id }));
        dk = sinirla({ duration: okunan }).duration;
      }
      const s = sinirla({ freq: b.freq, duty: b.duty, phase: b.phase });
      const aralik = frequencyRangeNotice(s.freq, id);
      if (aralik) uyarilar.add(aralik);
      bobinler.push({ coilId: id, frequency: s.freq, duty: s.duty, phase: s.phase, durationMinutes: dk });
    }
    // BG87: duty 0 / eksi yazılı bobin çalışmaz (kart 0'a çeker) → hepsi böyleyse seans başlamaz, bir kısmıysa hangileri olduğu yazar.
    const surulenler = bobinler.filter((b) => b.frequency !== 0);
    const dutysuz = surulenler.filter((b) => b.duty <= 0);
    if (baslatma && dutysuz.length > 0 && dutysuz.length === surulenler.length) return uyar(t("kontrol.ekran.dutySifir"));
    if (dutysuz.length > 0) uyarilar.add(t("kontrol.ekran.dutySifirBobin", { bobinler: dutysuz.map((b) => b.coilId).join(", ") }));
    if (uyarilar.size) platformAlert(t("kontrol.ekran.parametreGuvenligi"), Array.from(uyarilar).join("\n"));
    return { p, bobinler };
  };

  /** KT1b (Y402): iki Başlat düğmesinin ORTAK yolu — seçili bobinler TEK `/session/start` (tek paket, aynı an); seans süresi en
   *  uzun bobinin süresi (sunucu da aynı kuralı uygular), her bobin kendi süresi dolunca durur. Duty tavanı / E-stop / ölü-adam
   *  yolu iki düğmede AYNI (kart duty tavanını uygular — Y20 · Y221). */
  const handleStart = async (tur: BaslatmaTuru) => {
    if (screenJustChanged()) return;
    if (!(await requirePatient())) return;
    const effective = resolveEffectiveCoils();
    if (!effective) return;
    const okunan = bobinDegerleriniOku(effective, tur, true);
    if (!okunan) return;
    const { p, bobinler: bobinParametreleri } = okunan;
    // S-KT1d.4 (istem 110 R1 · Y425): 0 Hz ile PARK edilen bobin sürülmez → kart süresi seansı UZATMAZ (sunucuyla aynı kural); hepsi
    // parktaysa en uzun kart (sunucu seansı zaten geri alır — KT1d3).
    const surulenler = bobinParametreleri.filter((b) => b.frequency !== 0);
    const dk = Math.max(...(surulenler.length ? surulenler : bobinParametreleri).map((b) => b.durationMinutes));
    const ok = await startSession({
      patientId: selectedPatient?.id,
      patientName,
      mode: "Manuel",
      frequency: p.freq,
      duty: p.duty,
      intensity: 0, // Manuel'de hedef mT yok (parametre-temelli sürüş)
      phase: p.phase,
      durationMinutes: dk,
      coilIds: effective,
      bobinParametreleri,
      baslatmaTuru: tur,
      operatorEmail: operatorEmail,
      operatorName: seansiYapan,
    });
    if (!ok) await baslamadiUyar(deney ? t("kontrol.ekran.manuelBaslatilamadiArastirma") : t("kontrol.ekran.manuelBaslatilamadi"));
    else {
      untouched.applied(true);
      basladiIletisi(dk);
    }
  };
  const handleStartToplu = () => handleStart("toplu");
  const handleStartBobin = () => handleStart("bobin");
  /** KT1b: "Parametreleri Uygula"nın kaynağı — seans "Toplu Başlat"la başladıysa üst satır, değilse (bobin kartlarıyla başladı
   *  ya da seanssız / Otomatik sürüş) bobin kartları (KT1). Düğme altındaki satır bunu söyler. */
  const uygulaKaynagi: BaslatmaTuru = isActive && treatment?.baslatmaTuru === "toplu" ? "toplu" : "bobin";

  /**
   * SEANS ORTASINDA PARAMETRE GÜNCELLE (sahip isteği 2026-09-11).
   *
   * "100 Hz ile başlattım 20 dk, 10. dakikada 150 Hz yapmak istiyorum; hem toplu hem tek
   * bobin için, faz/duty/süre hepsi için değişiklik yapma özgürlüğü istiyorum."
   *
   * ⚠️ SEANSI YENİDEN BAŞLATMAZ. `handleStartManual` `/session/start` çağırır ve aktif
   * seans varken 409 döner; ayrıca seansı yeniden başlatmak geçmişte İKİNCİ bir kayıt
   * açar ve süre sayacını sıfırlardı. Bu yol yalnız ÇALIŞAN bobinlere yeni parametreyi
   * yollar (`/coil/batch` + `start: true` — firmware çalışan bobinde parametreyi
   * kesintisiz günceller) ve ardından seans kartı + doz kaydını tazeler.
   *
   * ⚠️ HEDEF = GERÇEKTEN ÇALIŞANLAR: "seçili ama durmuş" bir bobini bu düğmeyle
   * BAŞLATMAYIZ. Güncelleme düğmesinin bobin enerjilendirmesi, operatörün beklemediği
   * bir sürüş olurdu.
   */
  const untouched = useUntouchedValues(
    () => ({ bulk: { freq: masterFreq, duty: masterDuty, phase: masterPhase, duration: masterDuration }, cards: { ...panelDegerleriRef.current } }),
    snapshot.coils ?? [], (snapshot.coils ?? []).some((c) => c?.running), dbSessionId ?? null, kontrolHafizasi,
  );
  const handleParametreGuncelle = async () => {
    const calisanlar = (snapshot.coils ?? []).filter((c) => c?.running).map((c) => c.id);
    /* istanbul ignore if -- ULASILAMAZ: Parametreleri güncelle düğmesi yalnız çalışan bobin varken çizilir */
    if (calisanlar.length === 0) {
      platformAlert(t("kontrol.ekran.calisanYok"), t("kontrol.ekran.calisanYokGovde"));
      return;
    }
    // KT1 (Y395): her çalışan bobin KENDİ panel değeriyle (eskiden toplu satır hepsinin üstüne yazılıyordu). KT1b (Y402): seans
    // "Toplu Başlat"la başladıysa kaynak ÜST SATIR (hepsi aynı değer + süre), değilse bobin kartları (bobin başına süre).
    const okunan = bobinDegerleriniOku(calisanlar, uygulaKaynagi, false);
    if (!okunan) return;
    const { p, bobinler } = okunan;
    const devam = await untouched.confirm(bobinler, {
      remainingMin: isActive ? Math.ceil(remainingSec / 60) : undefined,
      bulkOnly: uygulaKaynagi === "toplu",
      stopNow: async (ids) => {
        const r = await apiPost<{ status?: string; results?: { status?: string }[] } | null>(
          "/coil/batch", { coil_ids: ids, freq: 0, duty: 0, phase: 0, duration: 0, start: false }, null, { durdurma: true });
        return r?.status === "success" && (r.results ?? []).every((s) => s.status === "success" || s.status === "stopped");
      },
    });
    if (!devam) return;
    const degeri = new Map(bobinler.map((b) => [b.coilId, b]));
    // TE-14 (e) (tezgâh 15-12, NOTLAR 19:34): seçili + bağlı ama DURMUŞ bobin bu düğmeyle başlamaz (tasarım: yalnız çalışan bobinler) —
    // kullanıcı B5'in döneceğini sandı. Sonuç penceresi durmuş bobini ve GERÇEK yeniden başlatma yolunu (düğme adlarıyla) söyler. Durum
    // basıldığı ANDAKİ canlı veriden (geç gelen telemetri: render'ın güncel `snapshot`'ı) okunur.
    const durmuslar = snapshot.coils // yukarıda en az bir çalışan bobin bulundu → dizi var
      .filter((c) => c && !c.running && selectedCoils.has(c.id) && isCoilConnected(c))
      .map((c) => c.id);
    const durmusEki = durmuslar.length === 0
      ? ""
      : isActive
        ? (deney ? t("kontrol.ekran.durmusBobinSeanstaArastirma", {
          bobinler: durmuslar.join(", "),
          uygula: t("kontrol.ekran.parametreleriUygula"),
          durdur: t("kontrol.panel.durdur"),
          baslat: uygulaKaynagi === "toplu" ? t("kontrol.ekran.topluBaslat") : t("kontrol.ekran.bobinAyarlariylaBaslat"),
        }) : t("kontrol.ekran.durmusBobinSeansta", {
          bobinler: durmuslar.join(", "),
          uygula: t("kontrol.ekran.parametreleriUygula"),
          durdur: t("kontrol.panel.durdur"),
          baslat: uygulaKaynagi === "toplu" ? t("kontrol.ekran.topluBaslat") : t("kontrol.ekran.bobinAyarlariylaBaslat"),
        }))
        : t("kontrol.ekran.durmusBobinSeansDisi", {
          bobinler: durmuslar.join(", "),
          uygula: t("kontrol.ekran.parametreleriUygula"),
          baslat: t("kontrol.panel.baslat"),
        });

    const stm = calisanlar.filter((id) => id <= STM_BOBIN_SAYISI);
    const esp = calisanlar.filter((id) => id > STM_BOBIN_SAYISI);
    type Satir = { status?: string; coilId?: number; kartReddetti?: boolean; mesaj?: string } | null;
    const istekler: Promise<{ status?: string; results?: Satir[]; sifirHzDurdurma?: boolean } | null>[] = [];
    if (stm.length > 0) {
      istekler.push(apiPost("/coil/batch", {
        coil_ids: stm, freq: p.freq, duty: p.duty, phase: p.phase, duration: p.duration * 60, start: true,
        bobin_parametreleri: stm.map((id) => {
          const b = degeri.get(id)!;
          return { coil_id: id, frequency: b.frequency, duty: b.duty, phase: b.phase, duration_minutes: b.durationMinutes };
        }),
      }, null));
    }
    for (const id of esp) {
      const b = degeri.get(id)!;
      istekler.push(apiPost(`/coil/${id}/control`, {
        freq: b.frequency, duty: b.duty, phase: b.phase, duration: b.durationMinutes * 60, start: true,
      }, null));
    }
    const sonuclar = await Promise.all(istekler);
    // ⚠️ TEYİT ZORUNLU (durdurma yolundaki ile AYNI kural): `/coil/batch` üst seviyede HEP
    // "success" der ve satır sonuçlarını `results[]` içinde taşır. Yalnız üst seviyeye
    // bakmak, hiçbir bobine ulaşmamış bir güncellemeyi "uygulandı" göstermek olurdu.
    const satirOk = (r: { status?: string } | null | undefined) => !!r && r.status === "success";
    // KT1d (S-BI.2): 0 Hz = DURDURMA (A-05) — sunucu o bobini durdurur ve STOP kuyruğa verildiyse satırı "stopped" döner. Bu bir
    // güncelleme HATASI değildir; "güncellenemedi" yalnız gerçekten ulaşmayan satırda ("invalid" vb.) kalır.
    const satirDurdu = (r: Satir | undefined) => !!r && r.status === "stopped";
    const hepsiOk = sonuclar.every((r) => {
      if (!satirOk(r)) return false;
      const satirlar = r?.results;
      return !Array.isArray(satirlar) || satirlar.every((s) => satirOk(s) || satirDurdu(s));
    });
    if (!hepsiOk) {
      // DT-K1 (istem 100 · Y74 · TD6 K3): kart bobinin duty'sini REDDETTİYSE satır kartın nedenini + eylemini (`mesaj`) taşır — uyarı
      // onu söyler. Seansta ret ACİL DURDUR yolundan BÜTÜN bobinleri durdurur ve mandalı kurar → "ESKİ parametrelerle sürülmeye devam
      // ediyor olabilir" gerçeğe aykırı; mandal + "önce Sıfırla" söylenir. Seanssız ret mandal kurmaz, reddedilen değer karta
      // uygulanmaz (bobin eski değerinde sürebilir) → genel uyarı doğru, neden önüne eklenir.
      const kartRedleri = sonuclar
        .flatMap((r) => r?.results ?? [])
        .map((s) => (s?.kartReddetti ? s.mesaj?.trim() : ""))
        .filter((m): m is string => !!m);
      const sonuc = kartRedleri.length > 0 && isActive
        ? [t("guvenlik.mandal.baslik"), t("guvenlik.mandal.onceSifirla")]
        : [t("kontrol.ekran.guncellenemediGovde")];
      platformAlert(t("kontrol.ekran.guncellenemedi"), [...kartRedleri, ...sonuc].join("\n"), { guvenlik: true });
      return;
    }
    untouched.applied();
    // KT1d: durdurulan bobinler — satırı "stopped" olan (kimliği yoksa sıradan: sunucu satırları istek sırasıyla döner) ya da
    // yanıtı `sifirHzDurdurma` taşıyan isteğin bütün bobinleri (gövde 0 Hz batch / ESP tekil ucu). İstek sırası: [STM batch] + ESP.
    const hedefler = [...(stm.length > 0 ? [stm] : []), ...esp.map((id) => [id])];
    const durdurulan = new Set<number>();
    sonuclar.forEach((r, i) => {
      if (r?.sifirHzDurdurma) hedefler[i].forEach((id) => durdurulan.add(id));
      (r?.results ?? []).forEach((s, j) => { if (satirDurdu(s)) durdurulan.add(s?.coilId ?? hedefler[i][j]); });
    });
    const durduEki = durdurulan.size > 0
      ? t("kontrol.ekran.bobinDurdurulduGovde", { bobinler: Array.from(durdurulan).sort((a, b) => a - b).join(", ") })
      : "";
    // Durdurulan bobin parametre KAYDINA girmez: koşu kaydı sunucuda kapandı (BI-A3); 0 Hz'i kayıt "1 Hz" diye yazardı (BI-A5).
    const surulen = bobinler.filter((b) => !durdurulan.has(b.coilId));
    // TE-14 (e): durmuş bobin satırı her sonuç penceresinin SONUNA (boş ekler atlanır).
    const ekle = (govde: string) => [govde, durduEki, durmusEki].filter(Boolean).join("\n");
    if (surulen.length === 0) {
      platformAlert(t("kontrol.ekran.bobinlerDurduruldu"), ekle(""));
      return;
    }
    // KT1b · Y5: girilen süre KALAN süredir — her bobin kendi süresi dolunca durur, seans en uzun (sürülen) bobinle biter.
    const kalanDk = Math.max(...surulen.map((b) => b.durationMinutes));
    // Kart + doz kaydı. ⚠️ Donanım zaten güncellendi; bu adım başarısız olursa sürüş
    // ETKİLENMEZ, yalnız kart eski frekansı gösterir → operatöre açıkça söylenir.
    // KT1: aynı değeri alan bobinler TEK değişiklik satırı (kayıt bobin grubunu da yazar) — farklı değerler ayrı satırlarda.
    const gruplar = new Map<string, BobinOkumasi[]>();
    for (const b of surulen) {
      const anahtar = `${b.frequency}|${b.duty}|${b.phase}|${b.durationMinutes}`;
      gruplar.set(anahtar, [...(gruplar.get(anahtar) ?? []), b]);
    }
    const kayitlar = await Promise.all(Array.from(gruplar.values()).map((g) =>
      apiPost<{ status?: string } | null>("/session/parametre_guncelle", {
        frequency: g[0].frequency, duty: g[0].duty, phase: g[0].phase, duration_minutes: g[0].durationMinutes,
        seans_kalan_dk: kalanDk, // KT1b: paralel grup istekleri AYNI seans bitişini yazar (en uzun bobin)
        coil_ids: g.map((b) => b.coilId),
      }, null, { silent: true }),
    ));
    const tek = gruplar.size === 1 ? surulen[0] : null;
    if (kayitlar.every((k) => k?.status === "success")) {
      platformAlert(
        t("kontrol.ekran.uygulandi"),
        ekle(tek
          ? t("kontrol.ekran.uygulandiGovde", {
              count: surulen.length, freq: decimalText(String(tek.frequency)), duty: decimalText(String(tek.duty)), phase: decimalText(String(tek.phase)), duration: tek.durationMinutes,
            })
          : t("kontrol.ekran.uygulandiGovdeBobinBasina", { count: surulen.length, duration: kalanDk })),
      );
    } else {
      // ⚠️ DONANIM GÜNCELLENDİ ama kayıt tazelenemedi — bu SESSİZ GEÇİLMEZ: üstteki kart
      // eski frekansı gösterir ve operatör uygulanan dozu yanlış okur.
      platformAlert(
        deney ? t("kontrol.ekran.kartTazelenemediArastirma") : t("kontrol.ekran.kartTazelenemedi"),
        ekle(tek
          ? (deney ? t("kontrol.ekran.kartTazelenemediGovdeArastirma", { freq: decimalText(String(tek.frequency)) }) : t("kontrol.ekran.kartTazelenemediGovde", { freq: decimalText(String(tek.frequency)) }))
          : (deney ? t("kontrol.ekran.kartTazelenemediGovdeBobinBasinaArastirma") : t("kontrol.ekran.kartTazelenemediGovdeBobinBasina"))),
      );
    }
  };

  // Manuel "Durdur": aktif seansı durdur (timer/not/history) + seçili bobinleri sıfırla.
  const handleStopManual = async () => {
    // ⚠️ IN-FLIGHT KAPISI (denetim 2026-08-17): AYNI durdurma turu iki kez BAŞLAMAZ.
    // Ağ kopukken tur 5 × 8 sn = ~40 sn sürüyordu ve buton `loading` yalnız `stopSession`
    // süresince true olduğu için ~8 sn'de yeniden basılabiliyordu → her basış 5 zaman aşımı daha
    // ekliyor, istemci ~48 sn meşgul kalıyordu.
    // ⚠️ REF, STATE DEĞİL: iki hızlı basış aynı React batch'inde state'i hâlâ `false` görür.
    // ⚠️ YENİ BASIŞ ATLANIR, uçuştaki tur İPTAL EDİLMEZ: abort komutu geri almaz, yalnız #74
    // teyidini yok eder ve durdurmayı sıfırdan başlatıp GECİKTİRİR.
    // ⚠️ BUTON DEVRE DIŞI BIRAKILMIYOR (sahip kararı): bir durdurma kontrolü kilitlenmez ve
    // ACİL DURDUR her zaman erişilebilir kalır.
    if (stopRoundRef.current) return;
    stopRoundRef.current = true;
    setStopRound(true);
    try {
    // D1.82: başlatma UÇUŞTAYKEN de seans durdurulur — kanca, geç gelen başlatma yanıtından SONRA STOP'u yeniden gönderir.
    if (isActive || starting) await stopSession().catch(/* istanbul ignore next -- SAVUNMA: stopSession reddetmez (iç try / catch false döner) */ () => {});
    // DURDURULACAK KÜME: "o an SEÇİLİ olanlar" DEĞİL, "gerçekten ÇALIŞANLAR + seçili olanlar".
    // Kullanıcı bir bobini başlattıktan sonra seçimden çıkarırsa (ör. başka bobinlere geçmek için),
    // "Durdur" o bobine hiç komut göndermiyordu → hayvanın üzerinde sessizce enerjili kalıyordu.
    // Çalışmayan bobine STOP göndermek idempotent ve zararsızdır; eksik göndermek değildir.
    const runningIds = (snapshot.coils ?? []).filter((c) => c?.running).map((c) => c.id);
    // ⚠️ D1.98 (sahip kararı "slot 8 kalsın" + Ö.4-Y8): ESP slotu STOP kümesinde SEÇİMDEN BAĞIMSIZ, KOŞULSUZ kalır —
    // başlatma seçimi görünür bobinlerle sınırlandı ama durdurma gönderimi azaltılmaz.
    const espSlotlari = (snapshot.coils ?? []).map((c) => c.id).filter((id) => id > STM_BOBIN_SAYISI);
    const targets = Array.from(new Set<number>([...Array.from(selectedCoils), ...runningIds, ...espSlotlari]));
    const stmCoils = targets.filter((id) => id <= STM_BOBIN_SAYISI);
    const espCoils = targets.filter((id) => id > STM_BOBIN_SAYISI);
    // #74: durdurma yanıtlarını DOĞRULA — apiPost hata/timeout'ta null döner (throw etmez); eskiden
    // yanıt yutuluyordu → STOP düşse bile kullanıcı bobinin durduğunu sanıyordu (per-coil panelle tutarsız).
    // ⚠️ PARALEL (denetim 2026-08-17): batch + ESP istekleri ESKİDEN seri `await` idi, yani
    // 4 istek 4 × 8 sn = 32 sn sürüyordu. Artık TOPLAM 8 sn.
    // Backend tarafı güvenli: `_mqtt_publish` çağrı başına benzersiz `client_id` kullanıyor
    // (sabit client_id KASITLI OLARAK yasak) ve `_emergency_stop_all` zaten aynı konulara
    // eşzamanlı publish yapıyor. `/session/stop` BİLEREK SERİ kaldı: donanıma dokunmadan önce
    // dakika-ortalamalarını yazıyor; bobin koşuları eşzamanlı kapatılırsa o kısmi dakika
    // sensör-özetinden düşer.
    // `Promise.all` reject ETMEZ: `apiPost` throw etmiyor, hata/timeout'ta null dönüyor.
    const istekler: Promise<DurdurmaYaniti>[] = [];
    if (stmCoils.length > 0) {
      istekler.push(
        apiPost<{ status?: string } | null>("/coil/batch", {
          coil_ids: stmCoils, freq: 0, duty: 0, phase: 0, duration: 0, start: false,
        }, null, { durdurma: true }), // D3I-A1.3 · Ö.4-Y8: STOP düz-HTTP kapısına bağlanmaz
      );
    }
    for (const coilId of espCoils) {
      istekler.push(
        apiPost<{ status?: string } | null>(`/coil/${coilId}/control`, {
          freq: 0, duty: 0, phase: 0, duration: 0, start: false,
        }, null, { durdurma: true }),
      );
    }
    const sonuclar = await Promise.all(istekler);
    const allOk = sonuclar.every(durdurmaOnaylandi); // "hata değil" ≠ "teyit" — kural `services/stopConfirm`
    if (!allOk && istekler.length > 0) {
      // UX-001 · Y562 karar 5: teyitsiz durdurmada gözlem notu penceresi AÇILMAZ (uyarının üstünü örtüyordu). Seans SONRA kapansa
      // da (WS geç gelir) açılmasın diye bayrak; yeni seans başlayınca sıfırlanır.
      teyitsizDurdurmaRef.current = true;
      setObsSession(null);
      platformAlert(
        t("kontrol.ekran.durdurmaOnaylanamadi"),
        t("kontrol.ekran.durdurmaOnaylanamadiGovde"),
        { guvenlik: true },
      );
    }
    } finally {
      stopRoundRef.current = false;
      setStopRound(false);
    }
  };

  // ── Seans-sonrası gözlem notu prompt'u (PyQt observation-notes) ──
  type ObsSess = {
    patientName: string; mode?: string; frequency?: number; intensity?: number; durationMinutes: number; obsKey?: number;
    /** D1.66: notun yazılacağı seansın DB kimliği. */
    dbSessionId?: number | null;
  };
  const [obsSession, setObsSession] = useState<ObsSess | null>(null);
  /** Son biten seans AI Pro ise numarası (YENİ-B2): not satırı kapatılsa da "Son deney" kartı bobinlerin süresini aynı kayıttan yazar. */
  const [bitenAiPro, setBitenAiPro] = useState<number | null>(null);
  /** GK6 YENİ-C9: satırın süresi ve durumu seansın kaydından (ekran sayacı bağlantı kopukken de işler). */
  const endedRecord = useEndedSessionRecord(obsSession?.dbSessionId ?? bitenAiPro, wsConnected, bitenAiPro !== null);
  const cutShort = wasCutShort(endedRecord);
  // UX-001 (+087, LISTE-243-TAMAM §1-5): not penceresi kendiliğinden AÇILMAZ — seans kartının yerinde isteğe bağlı TEK SATIR, dokununca
  // pencere. Açılan pencere YALNIZ o seansın (kimlik eşitliği): yeni seans biterse satır yeniden sorar, eski "açık" bilgisi taşınmaz.
  const [acikNot, setAcikNot] = useState<ObsSess | null>(null);
  // UX-006: Manuel toplu satırın "Gelişmiş ▸" katı (duty / faz) — varsayılan KAPALI; açık / kapalı Kontrol belleğinde (AP-B1 deseni: Hastalar'a
  // gidip dönünce açtığı kat açık kalır).
  const [gelismisAcik, setGelismisAcik] = useState(() => kontrolHafizasi?.current.gelismisAcik === true);
  /** SHP-24: Manuel'e yazılan kayıtlı ayar — "yüklendi, BAŞLAMADI" satırı; seans başlayınca / kapatılınca kalkar. INC-D-75 (4): değerler
   *  bellekten dönerken satır ve kip uyarısı da döner. */
  const [yuklenen, setYuklenen] = useState<Sablon | null>(() => kontrolHafizasi?.current.yuklenenAyar ?? null);
  useEffect(() => {
    kontrolHafizasinaYaz(kontrolHafizasi, "yuklenenAyar", yuklenen);
  }, [kontrolHafizasi, yuklenen]);
  const gelismisDegistir = () => {
    const yeni = !gelismisAcik;
    setGelismisAcik(yeni);
    kontrolHafizasinaYaz(kontrolHafizasi, "gelismisAcik", yeni);
  };
  // Durdurma turu KAPISI. Ref senkron (iki hızlı basış aynı batch'te state'i görmez); state
  // YALNIZ etiket için. ⚠️ Butonun `disabled`ına EKLENMEZ (sahip kararı: durdurma kontrolü
  // kilitlenmez) — kullanıcı sessizce yutulan bir dokunuş yerine "⏳ Durduruluyor…" görür.
  const stopRoundRef = useRef(false);
  const [stopRound, setStopRound] = useState(false);
  const lastSessionRef = useRef<ObsSess | null>(null);
  const prevActiveRef = useRef(isActive);
  const baslatmaDokunusu = useTapGuard();
  const { hold: baslatmaDokunusunuTut } = baslatmaDokunusu;
  /** UX-001: bu seansın durdurma turu teyitsiz bitti → gözlem notu sorulmaz (seans yeniden başlayınca sıfırlanır). */
  const teyitsizDurdurmaRef = useRef(false);
  const kartAcilDurdurRef = useRef<View>(null);
  // UX-001 · Y562 karar 5: ACİL DURDUR'dan sonra (mandal kurulu) gözlem notu penceresi AÇILMAZ — mandal seans kapanmadan ÖNCE de
  // SONRA da gelebilir (geç gelen veri); bekleyen not düşer, "Sıfırla" pencereyi geri getirmez. Her E-stop mandalı kurar (D1.81).
  const mandalAktif = snapshot.estopMandali?.aktif === true;
  // ✕ ile kapatılan satırların yeri (gözlem notu · yüklenen kayıtlı ayar): altındaki düğmeler ve ACİL DURDUR yerinden oynamaz.
  const noteSpace = useHeldSpace(isActive);
  const loadedSpace = useHeldSpace(isActive);
  useEffect(() => {
    if (mandalAktif && obsSession) setObsSession(null);
  }, [mandalAktif, obsSession]);
  // INC-A-39 (1): pencere (RN Modal, içinde ACİL DURDUR yok) kayan ACİL DURDUR görünürken AÇILMAZ — çalışan bobin, mandal, STM belirsiz,
  // teyitsiz acil durdurma, modül sürüşü, canlı seans; kural Ana Ekran'la tek kaynak (`useGozlemNotuGosterilebilir`).
  const gozlemGosterilebilir = useGozlemNotuGosterilebilir(snapshot);

  // Denetim 2. tur [4.1]: her seansa (isActive YÜKSELEN kenarı) benzersiz obsKey — modal'ın
  // sıfırlama anahtarı; aynı isimli iki hastada A'nın notu B'ye bulaşmasın (modal sözleşmesi
  // ObservationNotesModal'da). Sayaç ref'te: aynı seansın treatment tick'leri anahtarı DEĞİŞTİRMEZ.
  const seansSayacRef = useRef(0);
  const sayacOncekiAktifRef = useRef(false);
  const nesilRef = useRef(seansNesli);
  /** INC-B-46 (2) · INC-B-48 (2): arada boşluk GÖRÜLMEDEN geçilen seansların hayvan adları — kural Ana Ekran'la ortak (`seansAdiIlerlet`). */
  const seansAdlariRef = useRef(SEANS_ADI_YOK);
  useEffect(() => {
    // DA-01: `isActive` hiç düşmeden BAŞKA seans benimsendi (nesil değişti) → o da yeni seans kenarıdır.
    if (isActive && (!sayacOncekiAktifRef.current || nesilRef.current !== seansNesli)) {
      seansSayacRef.current += 1;
      teyitsizDurdurmaRef.current = false; // UX-001: yeni seans — önceki seansın teyitsizliği bunun notunu kapatmaz
      seansAdlariRef.current = SEANS_ADI_YOK;
      setYuklenen(null); // SHP-24: "yüklendi — BAŞLAMADI" seans başlayınca yanlış olur
      setBitenAiPro(null);
      // INC-B-40 (3): dokunulmamış not satırı yeni seansa kalmaz (B'nin notu A'nın kaydına yazılabiliyordu). AÇIK pencerenin notu korunur.
      setObsSession((bekleyen) => (bekleyen !== null && bekleyen === acikNot ? bekleyen : null));
    }
    sayacOncekiAktifRef.current = isActive;
    nesilRef.current = seansNesli;
    if (isActive && treatment) {
      const onceki = lastSessionRef.current?.obsKey === seansSayacRef.current ? lastSessionRef.current : null;
      // INC-B-46 (2): `isActive` hiç düşmeden (arka plan / iki mutabakat arası) BAŞKA seansa geçildi → bu ekrandan başlatılanın adı da taşınmaz.
      const baskaSeans = baskaSeansMi(onceki, dbSessionId);
      if (baskaSeans) setBaslatilanAd("");
      const gorunen = { patientName: baskaSeans ? canliHastaAdi : seansHastaAdi, dbSessionId };
      const simdi = durdurulanSeans(onceki, bayatAdSuz(onceki, gorunen, !baglantiYok, baslatilanAd), sessionStopping);
      const ad = seansAdiIlerlet(seansAdlariRef.current, onceki, simdi);
      seansAdlariRef.current = ad.adlar;
      lastSessionRef.current = {
        obsKey: seansSayacRef.current,
        // INC-B-38 (1): not penceresindeki ad da seansın hastası. INC-D-75 (2): hasta alanı seans kapanmadan boşalırsa AYNI seansın bilinen
        // adı korunur, sonraki seansa taşınmaz.
        patientName: ad.patientName,
        mode: treatment.mode,
        frequency: treatment.frequencyHz,
        intensity: treatment.intensityMt,
        durationMinutes: Math.round((treatment.durationSec ?? 0) / 60),
        dbSessionId: simdi.dbSessionId, // D1.66: not O seansın satırına gider (sunucu son seansı TAHMİN etmez)
      };
    }
  }, [isActive, treatment, canliHastaAdi, seansHastaAdi, dbSessionId, seansNesli, sessionStopping, baglantiYok, baslatilanAd, acikNot]);

  useEffect(() => {
    // INC-G1-2: kancanın KENDİ durdurma sonucu (/session/stop 409 · kartın Durdur'u · teyitsiz ACİL DURDUR) da pencereyi açmaz — kanca
    // bayrağı seansı kapatmadan ÖNCE kurar. `?.`: kancayı sahte eden eski kapılar alanı vermez (teyitli sayılır).
    if (prevActiveRef.current && !isActive && lastSessionRef.current && !teyitsizDurdurmaRef.current && !durdurmaTeyitsiz?.()) {
      setObsSession({ ...lastSessionRef.current });
    }
    if (prevActiveRef.current && !isActive) {
      const biten = lastSessionRef.current;
      setBitenAiPro(aiProSeansiMi(biten?.mode) ? biten?.dbSessionId ?? null : null);
      setBaslatilanAd(""); // INC-B-38 (1): biten seansın adı sonrakine taşınmaz
    }
    prevActiveRef.current = isActive;
  }, [isActive]);

  // ─── Render ───────────────────────────────────────────────────────────────
  const coils = snapshot.coils ?? [];
  // SHP-24: bobinin sürüş kipi — kayıtlı istek, yoksa kartın bildirdiği; ikisi de yoksa BİLİNMİYOR (null; varsayılmaz).
  const kipi = (id: number): boolean | null => {
    const c = coils.find((x) => x.id === id);
    return c?.unipolarIstek ?? c?.unipolar ?? null;
  };
  const kipler = Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => kipi(i + 1));
  const sablonGirdisi = {
    freq: masterFreq, duty: masterDuty, phase: masterPhase, duration: masterDuration,
    secili: Array.from(selectedCoils).filter((id) => stmBobiniMi(id) || gorunurBobinler(coils).some((c) => c.id === id)).sort((a, b) => a - b),
    unipolar: kipler.includes(null) ? null : (kipler as boolean[]),
  };
  /** SHP-24 · YÜKLEME ≠ BAŞLATMA: değerler Manuel'in girişlerine yazılır ve o sekme (duty / faz katı AÇIK) gösterilir — karta komut GİTMEZ,
   *  sürüş kipi YAZILMAZ. Kartlar da üst satırı izler (elle yazımdaki gibi); ayarda kart değeri varsa kart onu alır. */
  const sablonYuklendi = (s: Sablon) => {
    const a = s.ayar;
    const ust = { freq: String(a.frequency), duty: String(a.duty), phase: String(a.phase), duration: String(a.duration_minutes) };
    setMasterFreq(ust.freq);
    setMasterDuty(ust.duty);
    setMasterPhase(ust.phase);
    setMasterDuration(ust.duration);
    setSelectedCoils(new Set(a.coil_ids.length ? a.coil_ids : tumSlotIdleri()));
    tumSlotIdleri().forEach((id) => panelDegeriniKaydet(id, ust));
    a.bobin_parametreleri.forEach((b) => panelDegeriniKaydet(b.coil_id, {
      freq: String(b.frequency), duty: String(b.duty), phase: String(b.phase), duration: String(b.duration_minutes ?? a.duration_minutes),
    }));
    if (!gelismisAcik) gelismisDegistir();
    setYuklenen(s);
    sekmeSec("manual");
    // INC-D-75 (9): listenin aşağısından yüklenince satır görünür alanın ÜSTÜNDE kalır (kaydırma kabuğun) → aynı bilgi iletiyle de söylenir.
    // INC-B-46 (5): kip farklıyken de "BAŞLAMADI" + düğme adı söylenir; yön sözcüğü yok (yer kaydırmaya bağlı); ileti en çok 4 satır
    // gösterir ve sonundan (düğme adı) keser → uzun ad kısalır, hangi bobinlerin farklı olduğu iletiye girmez (ikisinin tamamı satırda).
    const harfler = Array.from(s.ad);
    const kisa = { ad: harfler.length > ILETI_AD_SINIRI ? `${harfler.slice(0, ILETI_AD_SINIRI - 1).join("")}…` : s.ad, dugme: baslatDugmesi(s) };
    emitToast(kipFarki(s).length > 0 ? (deney ? t("kontrol.sablon.iletiKipFarkliArastirma", kisa) : t("kontrol.sablon.iletiKipFarkli", kisa)) : (deney ? t("kontrol.sablon.iletiYuklendiArastirma", kisa) : t("kontrol.sablon.iletiYuklendi", kisa)), "info");
  };
  const kayitliAyarlar = useSavedSettings(etkinModul === null && activeTab === "sablon", {
    manuel: sablonGirdisi, kartlariAl: () => ({ ...panelDegerleriRef.current }), seansSuruyor: isActive, baglantiYok, onYukle: (s) => sablonYuklendi(s), research: userMode === "researcher",
  });
  const baslatDugmesi = (s: Sablon): string => (s.ayar.baslatma_turu === "bobin" ? t("kontrol.ekran.bobinAyarlariylaBaslat") : t("kontrol.ekran.topluBaslat"));
  /** Ayar kaydedilirkenki kipten farklı bobinler — GEÇ GELEN VERİ: canlı durumdan her çizimde; kip bilinmiyorsa fark iddia edilmez. */
  const kipFarki = (s: Sablon): number[] => (s.ayar.unipolar ?? []).flatMap((kayitli, i) => {
    const secilen = s.ayar.coil_ids;
    const simdi = kipler[i] ?? null;
    return (secilen.length === 0 || secilen.includes(i + 1)) && simdi !== null && simdi !== kayitli ? [i + 1] : [];
  });
  const kipiFarkli = yuklenen === null ? [] : kipFarki(yuklenen);
  const runningCount = coils.filter((c) => c?.running).length;
  /** Seans bayrağından BAĞIMSIZ donanım durumu (bkz. yukarıdaki uyarı bandı). */
  const hardwareRunningOutOfSession = runningCount > 0;
  // BG92 sınıfı: içerik parmağın altında yer değiştirdiyse (ekran bir basışla açıldı, hasta seçildi, liste kapandı, sekme değişti, seans bitti,
  // çalışma uyarısı girdi / çıktı) çift basışın ikincisi yeni yerindeki Başlat'a düşüp ONAYSIZ seans başlatmasın. Durdurma hiç beklemez.
  const yerlesimKuruldu = useRef(false);
  const hastaKimligi = selectedPatient?.id;
  useLayoutEffect(() => {
    if (yerlesimKuruldu.current) markScreenChange();
    yerlesimKuruldu.current = true;
    if (screenJustChanged()) baslatmaDokunusunuTut();
  }, [hastaKimligi, hastaIstendi, activeTab, isActive, hardwareRunningOutOfSession, baslatmaDokunusunuTut]);
  /** INC-A-34 (VG-2): kaydın toplam süresi (benimsemede / başlatmada kurulur; süre uzayınca ESKİ kalır — kart toplamı mutabakattan alır). */
  const kayitToplamSn = treatment?.durationSec ?? 0;

  const gorunur = gorunurBobinler(coils);
  const seciliBobinler = sablonGirdisi.secili;
  const canli = isActive || hardwareRunningOutOfSession;
  const arastirma = userMode === "researcher";
  const hedefYok = autoTarget === "";
  /** `requirePatient` ile AYNI ölçüt: hangi hayvana yapıldığı bilinmeyen seans başlamaz. */
  const hastaYok = !(selectedPatient?.id || patientName.trim());
  /** Y844: kartın kendi Başlat'ı seans açmaz; sürüş hastanın geçmişine yine de yazılır, hasta yoksa kart bunu söyler. */
  const coilRecord: CoilRecord = {
    fields: hastaYok ? null : {
      patient_id: selectedPatient?.id ?? "", patient_name: patientName, operator_name: seansiYapan, operator_email: operatorEmail,
    },
    missingText: arastirma ? t("kontrol.panel.kayitsizOrnek") : t("kontrol.panel.kayitsizHasta"),
  };
  const kabinIcerigi = hastaYok ? undefined : cabinContent(arastirma, selectedPatient?.species || snapshot.patient?.species);
  const bagliBobinler = baglantiYok ? [] : gorunur.filter(isCoilConnected).map((c) => c.id);
  const dozMetni = hedefYok || dozBos || autoLoading || elleDozBekliyor ? ""
    : t("kontrol.baslatma.dozDegeri", { hz: decimalText(autoFreq), duty: decimalText(autoDuty), dk: decimalText(autoDuration) });

  // Yerleşim (tasarım s. 20–33, 140–145): genişte iki sütun; bobin tablosunun kendi eni sütun başlıklı düzeni belirler.
  // Alçak pencerede (yan telefon, s. 161) solda hedefler, sağda doz ve Başlat; özet panelinin çizimi sığmaz.
  const { wide: genis, low: alcak } = columnRule({ contentWidth, height: pencereBoyu });
  const yanYana = genis || alcak;
  const tabloEni = yanYana ? contentWidth - Math.min(design.layout.side, contentWidth * 0.45) - design.layout.gap : contentWidth;
  const satirDuzeni: CoilRowLayout = design.phone || alcak ? "compact" : tabloEni >= (gelismisAcik ? 720 : COMPACT_CONTENT) ? "columns" : "stacked";
  const kutuEni = tabloEni >= COMPACT_CONTENT ? styles.quarter : styles.halfWidth;

  // 2.4.5 #9: cihaz kilitliyken sunucu her başlatmayı reddeder → Başlat'lar kapalı, nedeni üstlerinde (karar her çizimde canlı durumdan).
  const kartYok = boardMissingReason(snapshot, { wsConnected: !baglantiYok, haveRealData });
  const baslatKapali = baglantiYok || mandalAktif || kartYok !== null;
  const kilitMetni = startLockReason(snapshot.estopMandali);
  const baglantiNedeni = baglantiYok && eslesmemis ? (
    <LockReason text={t("kabuk.baglanti.eslesmemis")} onPress={eslesmeRehberiniAc} testID="kontrol-eslesme" />
  ) : baglantiYok ? (
    <LockReason text={deney ? t("kontrol.ekran.onceBaglaninArastirma") : t("kontrol.ekran.onceBaglanin")} testID="kontrol-once-baglanin" />
  ) : kilitMetni ? (
    <LockReason text={kilitMetni} testID="kontrol-once-kilit" />
  ) : kartYok ? (
    <LockReason text={kartYok} testID="kontrol-cihaz-yok" />
  ) : null;
  /** Kapalı "Otomatik Seansı Başlat"ın nedeni hemen üstünde (DA-07 · tasarım s. 20): bağlantı → hasta → hedef / boş alan. */
  const otomatikNedeni = baglantiNedeni ?? (hastaYok ? (
    <LockReason text={hastaNedeni(t, userMode, hedefYok && !yanYana)} onPress={() => setHastaIstendi(true)} testID="kontrol-once-hasta" />
  ) : autoLoading || !dozBos ? null : (
    <LockReason text={hedefYok ? (yanYana ? (deney ? t("kontrol.ekran.onceHedefArastirma") : t("kontrol.ekran.onceHedef")) : (deney ? t("kontrol.ekran.onceHedefSecinArastirma") : t("kontrol.ekran.onceHedefSecin"))) /* yan yanayken açıklaması kutuların altında yazar */ : (deney ? t("kontrol.ekran.bosAlanlariDoldurunArastirma") : t("kontrol.ekran.bosAlanlariDoldurun"))} testID="kontrol-once-hedef" />
  ));

  const bobinKutulari = (
    <CoilPicker
      coils={coils.length > 0 ? coils.map((c) => ({ ...c, connected: isCoilConnected(c) })) : BILINMEYEN_BOBINLER}
      selected={selectedCoils}
      onToggle={toggleCoil}
      labelFor={(id) => bobinSecimEtiketi(id, isCoilConnected(coils.find((c) => c.id === id) ?? { id }))}
    />
  );
  const seciliSayisi = <Text style={styles.quiet}>{t("kontrol.baslatma.seciliBobin", { count: seciliBobinler.length })}</Text>;

  // ── Hazır ayar ──
  const hedefler = (
    <View style={styles.wrap} accessibilityLabel={design.phone ? (deney ? t("kontrol.ekran.seansHedefiArastirma") : t("kontrol.ekran.seansHedefi")) : undefined}>
      {AUTO_TARGETS.map((hedef, i) => (
        <Pressable
          key={hedef}
          style={[styles.target, kutuEni, large && styles.wholeRow, autoTarget === hedef && styles.targetSelected]}
          onPress={() => { if (!screenJustChanged()) void applyAutoPreset(hedef); }}
          accessibilityRole="button"
          accessibilityState={{ selected: autoTarget === hedef }}
          testID={`kontrol-hedef-${i}`}
        >
          <Text style={styles.targetText}>{hedefEtiketi(t, hedef)}</Text>
        </Pressable>
      ))}
    </View>
  );
  // Telefonda başlık yazılmaz (tasarım s. 141, 144): sekmenin altındaki ilk şey hedeflerdir.
  const hedefBolumu = design.phone ? hedefler : <Section title={deney ? t("kontrol.ekran.seansHedefiArastirma") : t("kontrol.ekran.seansHedefi")}>{hedefler}</Section>;
  const sureHatasi = autoDuration.trim() !== "" && sessionMinutes(autoDuration) === null ? t("kontrol.ekran.sureOlmaz") : null;
  const dozKutulari = (
    <>
      {/* DA-07: doz hedefle gelir (öneri uçuştayken de yazılabilir). Genişte kutular baştan görünür ama hedef seçilmeden yazılamaz. */}
      {hedefYok && !yanYana ? null : (
        <View style={[styles.wrap, sureHatasi === null && styles.boxesLevel]} testID="kontrol-doz-kutulari">
          <ParamField style={kutuEni} label={t("kontrol.panel.frekansHz")} unit="Hz" value={autoFreq} editable={!hedefYok} onChangeText={elleDegis("freq", setAutoFreq)} />
          <ParamField style={kutuEni} label={t("kontrol.panel.dutyYuzde")} unit="%" value={autoDuty} editable={!hedefYok} onChangeText={elleDegis("duty", setAutoDuty)} />
          {/* ⚠️ DENETİM 2026-08-09 (Tier 2): bu değer CİHAZA GÖNDERİLMEZ. STM binary paketi
              (duty/phase/freq/duration) ve ESP MQTT komutu (freq/duty/phase/duration) mT alanı
              TAŞIMAZ — girilen sayı yalnız kayda yazılır. Etiket bunu söylemezse operatör
              yoğunluğu ayarladığını sanır ve gerçek doz beklediğinden farklı olur.
              Gerçek çözüm firmware'dedir (paketi genişlet + osiloskopla doğrula). */}
          <ParamField style={kutuEni} label={t("kontrol.ekran.yogunlukKayit")} unit="mT" value={hedefYok ? "" : autoIntensity} editable={!hedefYok}
            onChangeText={elleDegis("intensity", setAutoIntensity)} />
          <ParamField style={kutuEni} label={t("kontrol.panel.sureDk")} unit={t("kontrol.sinir.birimDk")} value={autoDuration} editable={!hedefYok}
            onChangeText={elleDegis("duration", setAutoDuration)}
            hata={sureHatasi} />
        </View>
      )}
      {hedefYok && yanYana ? <InfoLine text={deney ? t("kontrol.ekran.onceHedefSecinArastirma") : t("kontrol.ekran.onceHedefSecin")} testID="kontrol-hedef-ipucu" /> : null}
      {autoLoading && <InfoLine icon={<BookOpen />} text={t("kontrol.ekran.literaturAliniyor")} />}
      {/* INC-B-46 (1): her hata kolunda (ağ hatasında apiClient ileti GÖSTERMEZ) — hangi hedef alınamadı, hangisi seçili kaldı.
          INC-B-48 (3): elle değer varsa "değişmedi" denmez; yazılmayan alanların önceki değerde kaldığı söylenir. */}
      {oneriSatiri !== null && (
        <Notice tone="warn" live="polite" text={oneriMetni(oneriSatiri)} testID="kontrol-oneri-alinamadi"
          action={oneriSatiri.hedef !== autoTarget ? (
            <Button variant="secondary" label={t("kontrol.ekran.oneriElleSec", { hedef: hedefEtiketi(t, oneriSatiri.hedef) })}
              onPress={() => elleDozlaSec(oneriSatiri.hedef)} testID="kontrol-oneri-elle-sec" />
          ) : undefined} />
      )}
      {/* Denetim #01: doz kaynağı görünür olmalı. "default_wellness" = seçilen hedefin
          literatürde karşılığı yok, genel dozla devam ediliyor — operatör bunu bilmeli. */}
      {!autoLoading && autoKaynak === GENEL_DOZ && <InfoLine warn icon={<TriangleAlert />} text={t("kontrol.ekran.literaturYok")} />}
      {!autoLoading && autoKaynak === "literature_exact" && <InfoLine icon={<BookOpen />} text={t("kontrol.ekran.literaturUygulandi")} />}
      {/* UX-014: kısmi eşleşme de söylenir (eskiden hiçbir satır yoktu); kanıt düzeyi yalnız sunucu verirse. */}
      {!autoLoading && autoKaynak === "literature_partial" && <InfoLine icon={<BookOpen />} text={t("kontrol.ekran.literaturKismi")} />}
      {!autoLoading && autoKanit !== null && (
        <InfoLine text={t("kontrol.ekran.kanitDuzeyi", {
          duzey: autoKanit === "high" ? t("kontrol.ekran.kanit.high")
            : autoKanit === "medium" ? t("kontrol.ekran.kanit.medium") : t("kontrol.ekran.kanit.low"),
        })} />
      )}
    </>
  );
  // Seans bitince form, basılan "Durdur"un yerine gelir; ekran bir basışla açılır: çift basışın ikincisi Başlat'a gitmesin (BG92). Durdurma düğmeleri bu bölgede DEĞİL.
  const dokunusKapisi = baslatmaDokunusu.held ? "none" : "auto";
  const otomatikBaslat = (
    <View style={styles.start} pointerEvents={dokunusKapisi}>
      {otomatikNedeni}
      {hizliHastaSecimi}
      {seansiYapanSatiri}
      {/* INC-D-75 (1): öneri uçuştayken alanlar ÖNCEKİ hedefin dozunu gösterir → YALNIZ bu Başlat yanıtı bekler (durdurma ASLA; Manuel kendi
          değerleriyle sürer). Nedeni yukarıda: "Literatür önerisi alınıyor…". */}
      <Button
        size="lg"
        block
        icon={<Play />}
        label={deney ? t("kontrol.ekran.otomatikBaslatArastirma") : t("kontrol.ekran.otomatikBaslat")}
        onPress={handleStartAuto}
        disabled={loading || baslatKapali || hastaYok || autoLoading || elleDozBekliyor || dozBos}
        locked={seansKilidi}
        testID="kontrol-otomatik-baslat"
      />
    </View>
  );
  const ozetPaneli = (
    <SessionSummaryPanel
      cabin={{ connected: bagliBobinler, content: kabinIcerigi }}
      subjectLabel={arastirma ? t("kontrol.baslatma.ornek") : userMode === "pet_owner" ? t("kontrol.baslatma.hayvan") : t("kontrol.baslatma.hasta")}
      subject={patientName}
      target={hedefYok ? "" : hedefEtiketi(t, autoTarget)}
      dose={dozMetni}
      coils={seciliBobinler}
      footer={genis ? otomatikBaslat : undefined}
    />
  );
  const bobinTablosu = <CoilTable coils={coils} dimmed={seansBayat} {...coilStop} />;
  const hazirAyar = isActive ? (
    <>
      {seansSuruyorSatiri(true)}
      {genis ? null : bobinTablosu}
    </>
  ) : genis ? (
    <Panel testID="kontrol-hazir-ayar">
      {hedefBolumu}
      {dozKutulari}
      <Section title={t("kontrol.ekran.bobinSecimi")}>
        <View style={styles.coilLine}>{bobinKutulari}{seciliSayisi}</View>
      </Section>
    </Panel>
  ) : (
    <>
      <View style={styles.bare} testID="kontrol-hazir-ayar">{hedefBolumu}{alcak ? null : dozKutulari}</View>
      {alcak ? null : otomatikBaslat}
      <Panel title={t("kontrol.ekran.bobinSecimi")} action={seciliSayisi}>{bobinKutulari}</Panel>
      {ozetPaneli}
    </>
  );

  // ── Manuel ──
  /** TE-14 (f): seans sürerken satırlar kilitli — neden ve gerçek yol (düğme adlarıyla) tablonun üstünde BİR kez; kaynak her çizimde seanstan okunur. */
  const kilitNedeni = uygulaKaynagi === "toplu"
    ? (deney ? t("kontrol.ekran.kartKilidiTopluArastirma", { toplu: t("kontrol.ekran.topluBaslat"), uygula: t("kontrol.ekran.parametreleriUygula") }) : t("kontrol.ekran.kartKilidiToplu", { toplu: t("kontrol.ekran.topluBaslat"), uygula: t("kontrol.ekran.parametreleriUygula") }))
    : (deney ? t("kontrol.ekran.kartKilidiBobinArastirma", { uygula: t("kontrol.ekran.parametreleriUygula") }) : t("kontrol.ekran.kartKilidiBobin", { uygula: t("kontrol.ekran.parametreleriUygula") }));
  /* ── BOBİNLER (1–7) — FAZ 4, sahip kararı 2026-09-10 ──────────────────
     Eskiden İKİ grup vardı: "🔌 STM32 Bobinler (1–5)" ve "📶 WiFi ESP
     Bobinler (6–8)". Bobin 6-7 ESP8266'dan STM32'ye taşındı (PE13 / PE15,
     firmware NUM_COILS=7, paket 120 bayt) → ayrım kalktı, TEK grup.

     ⚠️ Slot 8 KOŞULLU çizilir (bkz. `gorunurBobinler`): cihaz yokken hayalet
     bir kart göstermemek için gizli, ama ESP bağlandığında ya da o slot
     ÇALIŞIYORKEN mutlaka görünür — görünmeyen bobin durdurulamıyordu
     (2026-09-11 saha arızası).

     ⚠️ TERMAL: hiçbir katmanda termal kesme YOK (sahip kararı A-47 + Y2;
     istemcideki 48 °C otomatik durdurması da 2026-10-02'de kaldırıldı). Panel
     48 °C üstünde YALNIZ görsel uyarı verir; ölçüm gelmeyen bobinde rozet
     "ölçüm yok" (—) gösterir. Bilinçli. */
  const bobinSatirlari = (
    <Panel flush title={espSlotuGorunur(coils) ? t("kontrol.ekran.bobinler18") : t("kontrol.ekran.bobinler17")} action={seciliSayisi} testID="kontrol-bobinler">
      {isActive && !baglantiYok && isStmConnected ? (
        <View style={styles.inset}><LockReason text={kilitNedeni} testID="kontrol-kart-kilidi" /></View>
      ) : null}
      {gorunur.length === 0 ? <View style={styles.inset}>{bobinKutulari}</View> : null}
      {gorunur.length > 0 && satirDuzeni === "columns" ? (
        <CoilColumnsHeader showAdvanced={gelismisAcik} values={!(isActive && uygulaKaynagi === "toplu")} />
      ) : null}
      <List>
        {gorunur.map((coil, i) => (
          <CoilParameterPanel
            key={coil.id}
            coilId={coil.id}
            layout={satirDuzeni}
            showAdvanced={gelismisAcik}
            selected={selectedCoils.has(coil.id)}
            onToggleSelected={toggleCoil}
            selectLabel={bobinSecimEtiketi(coil.id, isCoilConnected(coil))}
            connectionNote={i === 0}
            // INC-A-5 (UX-101): bağlantı yokken kartın durumu bilinmez → "bağlı değil" (Başlat + girişler pasif; DURDUR panelde bundan BAĞIMSIZ).
            connected={isCoilConnected(coil) && !baglantiYok}
            cihazBaglantisiYok={baglantiYok}
            eslesmemis={eslesmemis}
            running={coil.running}
            {...coilStop}
            objectTemp={coil.objectTemp}
            frequencyHz={coil.frequencyHz}
            dutyCycle={coil.dutyCycle}
            dutyEtkin={coil.dutyEtkin}
            remainingSec={coil.remainingSec}
            fazDerece={coil.phase}
            onDegerler={panelDegeriniKaydet}
            onBaslatmaUcusta={bobinUcusu}
            baslangicAl={kartBaslangici}
            record={coilRecord}
            magneticMt={coil.magneticMt}
            currentA={coil.currentA}
            akimOlcumu={akimOlcumuAcik(snapshot)}
            measuredFields={bobinOlcumAlanlari(coil.id, coil.measuredFields)}
            defaultFreq={readNumber(masterFreq, 100) ?? 100}
            defaultDuty={readNumber(masterDuty, 25) ?? 25}
            defaultPhase={readNumber(masterPhase, 0) ?? 0}
            defaultDuration={kartSuresi}
            // ⚠️ SABİT `true` DEĞİL: slot 8 ESP/MQTT ile sürülür. Sabit kalsaydı panel
            // o bobini `stmConnected`e kapatır ve ESP ACK'ini (`command_id`) hiç
            // beklemezdi → STM kopukken ESP bobini başlatılamaz, başlatılınca da
            // onayı doğrulanmazdı.
            stm32Driven={coil.stm32Driven ?? stmBobiniMi(coil.id)}
            stmConnected={isStmConnected}
            disabled={isActive}
            // KT1b (Y402): "Bobin Ayarlarıyla Başlat" seansında kart girişleri açık — Uygula onları okur (kartın Başlat'ı kilitli).
            girisAcik={isActive && uygulaKaynagi === "bobin"}
            kilitNedeni={kilitNedeni}
            latchReason={kilitMetni ?? undefined}
          />
        ))}
      </List>
    </Panel>
  );
  const topluPaneli = (
    <Panel
      title={t("kontrol.ekran.topluUygulama")}
      testID="kontrol-toplu"
      footer={(
        <View style={styles.start}>
          {seansSuruyorSatiri(false)}
          {/* KT1b (Y402): İKİ Başlat — adı, rengi ve ikonu ayrı; altında NE ile sürdüğünü söyleyen satır (Düğme etiketi gerçeği
              söylesin). İkisi de TEK `/session/start` (tek paket, aynı an); seans kartı hangisiyle başladığını yazar. */}
          {isActive ? null : (
            <View style={styles.start} pointerEvents={dokunusKapisi}>
              {baglantiNedeni}
              {hizliHastaSecimi}
              {seansiYapanSatiri}
              <View style={styles.start} testID="kontrol-baslat-satiri">
                <View style={styles.action} testID="kontrol-baslat-hucre">
                  <Button block icon={<Play />} label={t("kontrol.ekran.topluBaslat")} onPress={handleStartToplu} disabled={loading || baslatKapali}
                    locked={seansKilidi} testID="kontrol-toplu-baslat" />
                  <Text style={styles.quiet}>{t("kontrol.ekran.topluBaslatIpucu")}</Text>
                </View>
                <View style={styles.action} testID="kontrol-baslat-hucre">
                  <Button block variant="secondary" size="lg" icon={<SlidersVertical />} label={t("kontrol.ekran.bobinAyarlariylaBaslat")} onPress={handleStartBobin}
                    disabled={loading || baslatKapali} locked={seansKilidi} testID="kontrol-bobin-ayarlariyla-baslat" />
                  <Text style={styles.quiet}>{t("kontrol.ekran.bobinAyarlariylaBaslatIpucu")}</Text>
                </View>
              </View>
            </View>
          )}
          <View style={styles.start} testID="kontrol-durdur-satiri">
            {/* PARAMETRE GÜNCELLE — yalnız donanım ÇALIŞIRKEN görünür.
                ⚠️ Seans kapalıyken göstermek anlamsız (güncellenecek sürüş yok) ve
                operatörü "başlat" ile karıştırırdı. */}
            {hardwareRunningOutOfSession && (
              <View style={styles.action}>
                <Button block variant="secondary" size="lg" icon={<RefreshCw />} label={t("kontrol.ekran.parametreleriUygula")} onPress={handleParametreGuncelle}
                  disabled={loading} testID="kontrol-parametreleri-uygula" />
                {/* KT1b (Y402): Uygula'nın KAYNAĞI — seansı başlatan düğmeyle aynı (toplu → üst satır, bobin → kartlar). */}
                <InfoLine text={uygulaKaynagi === "toplu" ? (deney ? t("kontrol.ekran.uygulaKaynakTopluArastirma") : t("kontrol.ekran.uygulaKaynakToplu")) : t("kontrol.ekran.uygulaKaynakBobin")}
                  testID="kontrol-uygula-kaynagi" />
              </View>
            )}
            <View style={styles.action} testID="kontrol-durdur-hucre">
              {/* ⚠️ D1.82 · Y47 (sahip): durdurma kontrolü HİÇBİR istek sürerken kilitlenmez. Eskiden
                  `disabled={loading}` idi: `/session/start` askıdayken (≤ 8 sn) Durdur basılamıyordu (ölçüldü).
                  Etiket, sessizce yutulan dokunuş yerine geri bildirim verir. */}
              <Button block variant="dangerOutline" stops size="lg" icon={<StopSquare />} label={stopRound ? t("kontrol.ekran.durduruluyor") : t("kontrol.panel.durdur")}
                onPress={handleStopManual} testID="kontrol-durdur" />
            </View>
          </View>
        </View>
      )}
    >
      {yuklenen !== null && !isActive ? (
        <Notice tone={kipiFarkli.length > 0 ? "warn" : "info"} live="polite" onLayout={loadedSpace.measure} testID="kontrol-sablon-yuklendi"
          text={deney ? t("kontrol.sablon.yuklendiArastirma", { ad: yuklenen.ad, dugme: baslatDugmesi(yuklenen) }) : t("kontrol.sablon.yuklendi", { ad: yuklenen.ad, dugme: baslatDugmesi(yuklenen) })}
          action={<CloseButton onPress={() => { loadedSpace.hold(); setYuklenen(null); }} testID="kontrol-sablon-yuklendi-kapat" />}>
          {kipiFarkli.length > 0 ? <Text style={styles.warnText}>{t("kontrol.sablon.kipFarkli", { liste: bobinListesi(kipiFarkli) })}</Text> : null}
        </Notice>
      ) : loadedSpace.space}
      {/* UX-006 (Y684 a): üstte Frekans · Süre; duty / faz "Gelişmiş ▸" altında — katlıyken başlık DEĞERLERİ söyler (görünmeyen değerle
          sürüş olmaz). DUTY / FREKANS SINIRI EKLENMEZ (yalnız yerleşim). DA-10 (INC-A-44): sürüş kipi de bu katın altında. */}
      <View style={styles.wrap}>
        <ParamField style={styles.halfWidth} label={t("kontrol.panel.frekansHz")} unit="Hz" value={masterFreq} onChangeText={setMasterFreq} varsayilan="100" />
        <ParamField style={styles.halfWidth} label={t("kontrol.panel.sureDk")} unit={t("kontrol.sinir.birimDk")} value={masterDuration} onChangeText={setMasterDuration}
          hata={masterDk === null ? t("kontrol.ekran.sureOlmaz") : null} />
      </View>
      <View style={styles.linkLine}>
        <Button variant="link" icon={gelismisAcik ? <ChevronDown /> : <ChevronRight />} onPress={gelismisDegistir} expanded={gelismisAcik} testID="kontrol-gelismis"
          label={gelismisAcik ? t("kontrol.ekran.gelismisAcik") : t("kontrol.ekran.gelismisKapali", { duty: masterDuty.trim() || "25", faz: masterPhase.trim() || "0", kip: kipOzeti(coils) }) /* boş alan → Başlat'ın kullandığı varsayılan */} />
      </View>
      {gelismisAcik ? (
        <View style={styles.wrap} testID="kontrol-gelismis-icerik">
          <ParamField style={styles.halfWidth} label={t("kontrol.panel.dutyYuzde")} unit="%" value={masterDuty} onChangeText={setMasterDuty} varsayilan="25" />
          <ParamField style={styles.halfWidth} label={t("kontrol.panel.fazDerece")} unit="°" value={masterPhase} onChangeText={setMasterPhase} varsayilan="0" />
        </View>
      ) : null}
      {/* Sürüş kipi TOPLU panelde: bobin başına kip seçilir ama tek bir pakette
          gider (protokolde tek maske alanı var) → tek yer, tek kaynak. Seans
          aktifken kilitli: koşan sürüşün kipini ortasında değiştirmek doz
          tanımını bozar. DA-10: katlıyken seçilen kip başlıkta yazar; kart başka kiple sürüyorsa uyarı katlıyken de görünür. */}
      <DriveModePicker coils={coils} stmConnected={isStmConnected} disabled={isActive} katli={!gelismisAcik} />
    </Panel>
  );
  const manuelYani = (
    <>
      {topluPaneli}
      {genis && !isActive ? (
        <Panel>
          <CabinDrawing connected={bagliBobinler} running={gorunur.filter((c) => c.running).map((c) => c.id)} selected={seciliBobinler} content={kabinIcerigi}
            maxWidth={260} accessibilityLabel={t("kontrol.baslatma.kabin", { liste: bobinListesi(seciliBobinler) || t("kontrol.baslatma.secilmedi") })} />
        </Panel>
      ) : null}
    </>
  );

  const sekme = etkinModul === null ? activeTab : null;
  const hazirAyarYani = genis ? (isActive ? bobinTablosu : ozetPaneli)
    : alcak && !isActive ? <View style={styles.bare} testID="kontrol-doz-sutunu">{dozKutulari}{otomatikBaslat}</View> : undefined;
  const yan = sekme === "automatic" ? hazirAyarYani
    : sekme === "manual" ? manuelYani
      : sekme === "sablon" ? kayitliAyarlar.save : undefined;

  return (
    <Page testID="kontrol-ekrani">
      {/* HASTA KAPISI — `soft` (2026-08-07): seçim kartı üstte durur ama EKRAN GİZLENMEZ.
          ⚠️ Sert kapı burada TEHLİKELİ olurdu: hasta seçili değilken ACİL DURDUR butonu da
          gizlenir, bobinler çalışırken operatör onlara ULAŞAMAZDI. Seansı asıl engelleyen
          şey başlatma yolundaki `requirePatient` sert kontrolüdür. */}
      <PatientGate soft pickerInContent seansSuruyor={isActive} secimIcerikte={arastirma && sekme === "aipro"}
        otherListOpen={!!hizliHastaSecimi} onListOpen={() => setHastaIstendi(false)}>
      {/* ── Active Session Progress ────────────────────────────── */}
      {/* DONANIM UYARISI: kart yalnız KENDİ seans state'ine (useSessionControl) bakıyordu. AI Pro,
          AI-Auto, fiziksel kontrol veya başka bir istemci bobinleri enerjileyebilir ama session_*
          yayınlamaz → `isActive` false kalır ve ekran "Seans Bekleniyor" derken hayvanın üzerinde
          bobinler çalışıyor olabilir. DashboardScreen'de bu koruma vardı, burada yoktu.
          ⚠️ L1-7.10 · İG-6.11 (a): bant WS'te AKTİF seans varken (başka istemci / AI Pro başlattı; kart yalnız açılışta
          `/session/active` okur) "seans bağlamı dışında" diyordu — YANLIŞ. O durumda metin AKTİF SEANS'ı söyler. Yalnız METİN
          değişir: bandın görünme koşulu, ACİL DURDUR ve kartın Durdur yolu AYNI. Kapı: ControlScreen.L1_7_10.sessionOffCard.test.tsx */}
      {/* Bu ekran seansı başlatırken bobin seans kartından önce sürülür: uyarı o arada yanıp sönmez. İstek sonuçsuz kalırsa `starting` düşer, uyarı çıkar. */}
      {!isActive && !starting && hardwareRunningOutOfSession && (
        <Notice tone="danger" text={wsSeans
          ? (deney ? t("kontrol.ekran.seansKartDisindaArastirma", { count: runningCount }) : t("kontrol.ekran.seansKartDisinda", { count: runningCount }))
          : t("kontrol.ekran.donanimCalisiyor", { count: runningCount })} testID="kontrol-donanim-uyarisi" />
      )}
      {/* UX-005 (+099): seans YOKKEN boş "Seans Bekleniyor" kartı çizilmez — sekmeler hasta kartının hemen altında. */}
      {isActive ? (
      <View testID="kontrol-seans-karti">
      <SessionProgressCard
        isActive={isActive}
        // DA-05: bağlantı yokken ad da bayattır → yazılmaz.
        subject={seansHastaAdi && !baglantiYok ? (
          <Text style={styles.subject} numberOfLines={2} testID="kontrol-seans-hasta">
            <Text style={styles.subjectName}>{seansHastaAdi}</Text>
            {(canliHastaAdi ? [speciesLabel(t, canliHasta.species), sahipYazisi(t, canliHasta.owner, userMode)] : []).filter(Boolean).map((x) => ` · ${x}`).join("")}
          </Text>
        ) : null}
        // Yan tutulan telefonda kart kısa kalır (tasarım s. 161); dik telefonda ve genişte çizim kartın içinde (s. 29, 140).
        cabin={isLandscapePhone ? undefined : {
          connected: bagliBobinler,
          running: gorunur.filter((c) => c.running).map((c) => c.id),
          content: cabinContent(arastirma, snapshot.patient?.species ?? selectedPatient?.species, treatment?.mode),
        }}
        mode={treatment?.mode ?? "Sistem Hazır"}
        elapsedSec={time.elapsedSec}
        remainingSec={time.remainingSec}
        paused={time.paused}
        // INC-A-34 (VG-2, D1.70): seans ortasında süre değişince toplam mutabakattan (geçen + kalan); süresiz / kapalıyken kaydın değeri.
        durationSec={isActive && kayitToplamSn > 0 ? time.elapsedSec + time.remainingSec : kayitToplamSn}
        {...sessionCardValues(wsSeans, treatment)}
        intensityMt={treatment?.intensityMt ?? 0}
        // D1.89 · İG-6.11 (b): ölçülen yoğunluk/tepe ve AI Pro duty temsili WS `activeTreatment`ten gelir — yerel kopya
        // (`useSessionControl`) bunları HİÇ doldurmuyordu, "(ölçülen)" rozeti üretimde çizilmiyordu.
        // INC-A-34 (VG-2): canlı durum VARKEN yalnız onun değeri — benimseme kopyası seans boyunca donuyor, ölçüm düşünce (D1.76 → null)
        // eski mT ölçülmüş gibi kalıyordu (D1.89). Canlı durum yoksa kancanın değeri.
        measuredIntensityMt={wsSeans ? wsSeans.measuredIntensityMt ?? null : treatment?.measuredIntensityMt ?? null}
        measuredPeakMt={wsSeans ? wsSeans.measuredPeakMt ?? null : treatment?.measuredPeakMt ?? null}
        dutyTemsilYuzde={wsSeans ? wsSeans.dutyTemsilYuzde ?? null : null}
        odakDozMt={wsSeans ? wsSeans.odakDozMt ?? null : null}
        odakBobinSayisi={wsSeans ? wsSeans.odakBobinSayisi ?? null : null}
        // KT1 (Y395): bobinler farklı frekansta sürülebilir — çip kartın bildirdiği (ACK) çalışan bobin frekanslarından.
        bobinFrekanslari={isActive ? coils.filter((c) => c?.running).map((c) => c.frequencyHz) : null}
        onStop={stopSession}
        onEmergencyStop={emergencyStop}
        loading={sessionStopping}
        stopping={stopping}
        // INC-A-34 (VG-1): soket kopunca / eşleşme düşünce (SHP-6 canlı durumu boşaltır, `telemetryStale` de false olur) kart BAYAT — nabız
        // atan "AKTİF SEANS" kalmaz (UX-101). Kart ve ACİL DURDUR'u yerinde kalır (durdurma erişimi azaltılmaz).
        stale={seansBayat}
        stopped={coilsStopped}
        awaitingFirstData={awaitingFirstData && !time.frozen}
        acilDurdurRef={kartAcilDurdurRef}
      />
      </View>
      ) : null}
      {/* UX-001 (+087): gözlem notu satırı — güvenlik koşulları penceresiyle AYNI (durdurma turu yok · `useGozlemNotuGosterilebilir`: teyitsiz
          durdurmada, mandalda, enerjili bobinde, canlı seansta YOK). Atla = not sorulmaz (pencerenin "Atla"sıyla aynı). */}
      {obsSession !== null && acikNot !== obsSession && !stopRound && gozlemGosterilebilir ? (
        <Notice testID="kontrol-gozlem-satiri" onLayout={noteSpace.measure} icon={endedRecord === null ? undefined : cutShort ? <History /> : <CircleCheck />}
          title={wasCompleted(endedRecord) ? (deney ? t("hasta.gozlem.tamamlandiArastirma") : t("hasta.gozlem.tamamlandi")) : cutShort ? (deney ? t("hasta.gozlem.yaridaKaldiArastirma") : t("hasta.gozlem.yaridaKaldi")) : (deney ? t("hasta.gozlem.bittiArastirma") : t("hasta.gozlem.bitti"))}
          text={[obsSession.patientName, endedRecord && seansSureMetni(t, endedRecord)].filter(Boolean).join(" · ")}
          action={(
            <View style={styles.noteActions}>
              <View style={styles.noteOpen}>
                {/* 320 px'te simge, "(isteğe bağlı)"yı üçüncü satıra itip kestiriyordu. */}
                <Button variant="secondary" icon={contentWidth < NARROW_PHONE ? undefined : <Pencil />} label={arastirma ? t("hasta.gozlem.satirAcNumune") : t("hasta.gozlem.satirAc")}
                  onPress={() => setAcikNot(obsSession)} testID="kontrol-gozlem-satiri-ac" />
              </View>
              <CloseButton label={t("hasta.gozlem.satirAtla")} onPress={() => { noteSpace.hold(); setObsSession(null); }} testID="kontrol-gozlem-satiri-atla" />
            </View>
          )} />
      ) : noteSpace.space}
      {/* BG79 · Y777: elektrik kesintisinde yarıda kalan seansın tek satırı (Ana Ekran'la aynı bileşen; kimliksizken adsız). */}
      <InterruptedSessionNotice idle={!isActive && !hardwareRunningOutOfSession && !tanitimAcik} connected={wsConnected} profile={userMode} showName={!!operatorEmail} />
      {/* UX-023 gizle mantığı: kartın ACİL DURDUR'u (yalnız etkin seans kartında çizilir) görünür alandayken de kayan çubuk gizlenir. */}
      {isActive && <KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />}

      {/* ── ACİL DURDUR — sekme İÇERİĞİNDEN ÖNCE ────────────────────────────────
          ⚠️ HASTA GÜVENLİĞİ [ekranB-2, 2026-09-04]: bu düğme sayfanın SONUNDAYDI; Manuel
          sekmesinde 8 bobin kartının altında ~3000 px derinde kalıyordu. Kayan
          `GlobalEmergencyStop` bunu telafi ediyor sanılıyordu ama o da yalnız
          `running || activeTreatment` iken çizilir ve STM çevrimdışıyken bobin durumu
          BİLİNMEDİĞİ için gizleniyordu. Düğme artık sekme çubuğunun ÜSTÜNDE: hangi sekme
          açık olursa olsun, kaydırmadan erişilir. AŞAĞI TAŞIMA.
          Y832: bilgisayarda, seans kartı ve sol menünün altındaki çubuk ekrandayken çizilmez (`useMiddleStopNeeded`). */}
      {middleStop ? (
      <>
      <PinnedStop>
      <TouchableOpacity ref={tumAcilDurdurRef} style={[sessionStopStyles.button, !canli && !stopUnconfirmed && sessionStopStyles.idle, YAPISKAN_ACIL_DURDUR]} {...stopAllPress}
        testID="kontrol-acil-durdur-tum"
        accessibilityRole="button"
        accessibilityLabel={kritikMetin("guvenlik.acilDurdur.tumBobinlerEtiketi")}
        accessibilityHint={kritikMetin("guvenlik.acilDurdur.erisimIpucu")}>
        {/* Teyitsiz yazıda satır sınırı YOK: web'de "…" olumsuzluğu keser (Y222). */}
        {stopUnconfirmed
          ? <StopLabel textStyle={sessionStopStyles.text} text={kritikMetin("guvenlik.acilDurdur.dugmeTeyitsiz")} />
          : <StopLabel textStyle={sessionStopStyles.text} numberOfLines={2} adjustsFontSizeToFit text={kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme")} />}
      </TouchableOpacity>
      </PinnedStop>
      {/* D1.E02 · A-51: bu düğme ÇİZİLDİĞİ sürece kayan ACİL DURDUR gizlenir; ekran çökerse işaret de sökülür.
          UX-023 gizle mantığı (G5-K SESSİZ ölçü, yan telefon 800 × 360): hasta + seans kartı düğmeyi görünür alanın altına itiyordu →
          işaret YALNIZ düğme görünür alandayken sayılır (UX-098 yöntemi); seans kartının ACİL DURDUR'u da kendi işaretini taşır. */}
      <KendiDurdurmaIsareti hedef={tumAcilDurdurRef} pinned={stopPinned} />
      </>
      ) : null}
      {/* Hasta listesi ACİL DURDUR'un ALTINDA açılır, onu ne örter ne iter (tasarım s. 21). */}
      <PatientPickerOutlet />

      {/* GA (istem 53) B3: geliştirici modülü seçicisi — ACİL DURDUR düğmesinin ARKASINDA (düğmenin yeri DEĞİŞMEZ); modüller gizliyken
          (varsayılan, Y299) hiç çizilmez. Modül seçiliyken PEMF sekmeleri yerine modülün paneli. */}
      <ModulePicker etkin={etkinModul} onSec={setEtkinModul} />

      <Page
        side={yan}
        sideFirst={sekme === "manual"}
        columnsWhenLow
        testID="kontrol-sutunlar"
        head={etkinModul !== null ? <ModulPaneli kimlik={etkinModul} /> : (
          <Tabs value={activeTab} onChange={pressTab} testID="kontrol-sekmeler" items={[
            // UX-014 (Y562 karar 9): sekme adı "Hazır ayar (literatür)"; seans MODU değeri / gösterimi "Otomatik" AYNEN (kayıt + geçmiş).
            { key: "automatic", label: t("kontrol.sekme.hazirAyar"), shortLabel: t("kontrol.sekme.hazirAyarKisa"), icon: <BookOpen />, testID: "kontrol-sekme-automatic" },
            { key: "manual", label: t("kontrol.sekme.manuel"), icon: <SlidersHorizontal />, testID: "kontrol-sekme-manual" },
            { key: "sablon", label: t("kontrol.sekme.kayitliAyarim"), shortLabel: t("kontrol.sekme.kayitliKisa"), icon: <Star />, testID: "kontrol-sekme-sablon" },
            { key: "aipro", label: t("kontrol.sekme.aiPro"), icon: <Focus />, locked: activeTab === "aipro" || wsSeans !== null || aiVisionFresh ? null : aiProKilidi, opens: true, testID: "kontrol-sekme-aipro" },
          ]} />
        )}
      >
        {sekme === "automatic" ? hazirAyar : sekme === "manual" ? bobinSatirlari : sekme === "sablon" ? kayitliAyarlar.list : null}
        {sekme === "aipro" ? (
          <AiProPanel
            patientName={patientName}
            secilebilirModeller={aiProModelleri}
            kullaniciKipi={userMode || ""}
            sessionPerson={seansiYapan}
            bobinSuresiSn={bitenAiPro === null ? null : endedRecord?.surus_sn}
          />
        ) : null}
        {/* Canlı E-alanı: yalnız seans sürerken ve değer varken çizilir. ACİL DURDUR'un ALTINDA: araya girip düğmeyi aşağı itmez (tasarım s. 91). */}
        <EFieldBar />
        {/* Y306 (madde 6): kabin sensörü (MLX) AYRI kart — ACİL DURDUR'un ALTINDA, sekme içeriğinin arkasında (tasarım s. 20). */}
        <CabinSensorCard />
        {/* GA (istem 53): CANLI ALAN HARİTASI — varsayılan KAPALI, sekme içeriğinin ALTINDA (ACİL DURDUR'un yeri DEĞİŞMEZ); yalnız
            gösterim, açıkken sunucuya abone olur. */}
        <FieldMapCard />
      </Page>

      {/* SHP-22 (Y554) · INC-D-81 (1): bildirim izni seanstan ÖNCE ya da BİTİNCE — sürüşte telefonun izin penceresi ACİL DURDUR'u örterdi (Y221).
          DA-24 (INC-D-83 PUI-1): sayfanın SONUNDA — kart bağlantıyla / seansla gelip gidince üstündeki Başlat / Durdur düğmeleri kaymaz.
          DA-25 (GUV-3 / TD-3): tek bobinin Başlat'ı uçuştayken de çizilmez. */}
      {isActive || loading || stopping || ucustakiBobinler.size > 0 ? null : <NoticePermitCard seansEkrani />}

      {/* Gözlem notu modalı seans BİTİNCE otomatik açılır ve tam ekranı kaplar → o sırada donanım
          hâlâ enerjiliyse (yerel sayaç bitti ama backend/bobin durmadıysa) ACİL DURDUR'a erişimi
          kapatıyordu. Bobin çalışırken modalı AÇMA; önce durdurma erişimi kalsın, not sonra alınır.
          UX-001: durdurma turu sürerken (bobin STOP'larının teyidi gelmeden) de AÇMA — teyitsiz biterse hiç açılmaz. */}
      <ObservationNotesModal
        // INC-G1-5: mandal kuruluyken pencere HİÇBİR karede görünmez (etki kapatana dek bir kare yanıp sönüyordu).
        visible={obsSession !== null && acikNot === obsSession && !stopRound && gozlemGosterilebilir}
        session={obsSession}
        onClose={() => setObsSession(null)}
        numune={arastirma}
      />
      </PatientGate>
    </Page>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────
/** Hiç anlık durum gelmemişken seçilebilen bobinler: yedi STM bobini, bağlı sayılmaz (ESP'nin varlığı BİLİNMEZ). */
const BILINMEYEN_BOBINLER = Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => ({ id: i + 1, connected: false, running: false }));

/** Hasta eksikken yazan neden, profilin kendi sözcüğüyle; telefonda hedef de eksikse ikisi tek cümlede (tasarım s. 144). */
function hastaNedeni(t: TFunction, mode: UserMode, withTarget: boolean): string {
  if (mode === "researcher") return withTarget ? t("kontrol.baslatma.onceOrnekHedef") : t("kontrol.baslatma.onceOrnek");
  if (mode === "pet_owner") return withTarget ? t("kontrol.baslatma.onceHayvanHedef") : t("kontrol.baslatma.onceHayvan");
  return withTarget ? t("kontrol.baslatma.onceHastaHedef") : t("kontrol.baslatma.onceHasta");
}

/** Kutuların altındaki açıklama: dozun kaynağı, ne yapılacağı. */
function ParamField({
  label, unit, value, onChangeText, varsayilan, editable, hata = null, style,
}: {
  label: string; unit: string; value: string; onChangeText: (v: string) => void;
  /** Kutu boş bırakılırsa sürülecek değer — kutuda soluk yazar (BG78: boş kutu sessizce varsayılana dönmez). */
  varsayilan?: string;
  editable?: boolean;
  /** Olmaz değerin nedeni — kutunun hemen altında. */
  hata?: string | null;
  style: ViewStyle;
}) {
  const styles = useDesignStyles(createStyles);
  return (
    <View style={style}>
      {/* TR klavyede ondalık ayırıcı VİRGÜLDÜR. `parseFloat("1,5")` → 1 döndüğü için "1,5 mT"
          yazan operatör sessizce 1 mT ile seans başlatıyordu. Değer noktayla SAKLANIR, kutuda
          dilin ayırıcısıyla yazar (`decimalText`) → operatör ne gönderdiğini görür.
          `keyboardType="decimal-pad"`: iOS'ta "numeric" ondalık tuşu göstermiyordu. */}
      <TextField
        label={label}
        unit={unit}
        accessibilityLabel={label}
        value={decimalText(value)}
        onChangeText={(v) => onChangeText(v.replace(",", "."))}
        editable={editable}
        invalid={hata !== null}
        keyboardType="decimal-pad"
        placeholder={varsayilan}
        selectTextOnFocus
      />
      {hata !== null ? (
        <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="kontrol-kutu-hatasi">{hata}</Text>
      ) : null}
    </View>
  );
}

/*
 * Y330 (sahip 26-11; Y60 DEĞİŞTİ): ekranın KENDİ "TÜM BOBİNLERİ ACİL DURDUR" düğmesi aşağı kaydırırken görünür alanda KALIR — YENİ
 * düğme eklenmez. Yapışkan stil `YAPISKAN_ACIL_DURDUR` (theme/tokens — GI3 GB-B4: Ana Ekran ile TEK kaynak). Aradaki kaplar (PatientGate
 * parçası, ekran kabı) kırpmaz; içerik altındaki AppShell boşluğu aynen. Basınca AYNI `emergencyStop` (`performEmergencyStop`, Ö.4-Y8);
 * A-51 + UX-023 gizle mantığı: kayan ACİL DURDUR yalnız bu düğme (ya da seans kartınınki) GÖRÜNÜR ALANDAYKEN gizlenir
 * (`KendiDurdurmaIsareti hedef`) — rayda / yerelde düğme görünür alanın dışındayken kayan çubuk geri gelir.
 */

// ─── Styles ───────────────────────────────────────────────────────────────────
const createStyles = (d: Design) =>
  StyleSheet.create({
    fill: { flex: 1 },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    warnText: { color: colors.warn, fontSize: d.type.small },
    /** Telefonda hedefler ve doz çerçevesiz durur (tasarım s. 140). */
    bare: { gap: d.space.lg },
    inset: { paddingHorizontal: d.layout.pad, paddingVertical: d.space.md },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
    // Yanındakinin başlığı iki satıra inse de kutular aynı hizada (s. 175); hata yazısı varken üstten hizalı.
    boxesLevel: { alignItems: "flex-end" },
    quarter: { flexGrow: 1, flexBasis: "22%", minWidth: 110 },
    halfWidth: { flexGrow: 1, flexBasis: "45%", minWidth: 110 },
    wholeRow: { flexBasis: "100%" }, // yazısı büyütülmüş telefonda «Rejenerasyonu» yarım satıra sığmaz
    target: {
      minHeight: d.control.min,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: d.space.xs,
      paddingHorizontal: d.phone ? d.space.xs : d.space.sm,
      borderWidth: 1,
      borderColor: colors.controlLine,
      borderRadius: radius.control,
    },
    targetSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    // Telefonda "Enflamasyon Azaltma" tek satıra sığsın (tasarım s. 141).
    targetText: { color: colors.text, fontSize: d.phone ? d.type.body - 1 : d.type.body, fontWeight: "500", textAlign: "center" },
    fieldError: { marginTop: d.space.xs, color: colors.dangerText, fontSize: d.type.small },
    coilLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    linkLine: { flexDirection: "row" },
    start: { flexGrow: 1, flexShrink: 1, width: "100%", gap: d.space.md },
    action: { width: "100%", gap: d.space.sm - 2 },
    // Telefonda uzun düğme yazısı ikinci satıra iner; kapatma düğmesi kartın içinde kalır.
    noteActions: { flexDirection: "row", alignItems: "center", gap: d.space.sm, flexShrink: 1, maxWidth: "100%" },
    noteOpen: { flexShrink: 1 },
    subject: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body },
    subjectName: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
  });
