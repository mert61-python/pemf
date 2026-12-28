// Author: mertaygn, cglrgrkn
/**
 * ControlScreen — Tam Tedavi Kontrol Ekranı
 *
 * Python unified_control_window.py'nin React karşılığı.
 * Sekmeler: Otomatik Mod | Manuel Mod | AI Pro
 */
import { useState, useCallback, useEffect, useRef } from "react";
import { useOperator } from "@/context/OperatorContext";
import {
  Text,
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
} from "react-native";
import { colors, spacing, typography, radius, rf, rs, layoutMax, touch, YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";
import { emitToast } from "@/services/toastBridge";
import { HastaHizliSecim } from "@/components/domain/HastaHizliSecim";
import type { ActiveTreatment, BaslatmaTuru, CoilStatus } from "@/types/domain";
import { useLiveData } from "@/context/LiveDataContext";
import { useSeansBenimseme } from "@/hooks/useSeansBenimseme";
import { useSessionClock } from "@/hooks/useSessionClock";
import { useSessionControl, type BobinParametresi } from "@/hooks/useSessionControl";
import { useEslesmemis } from "@/hooks/useEslesmemis";
import { useResponsive } from "@/hooks/useResponsive";
import { eslesmeRehberiniAc } from "@/services/eslesmeDurumu";
import { baskaSeansMi, bayatAdSuz, durdurulanSeans, SEANS_ADI_YOK, seansAdiIlerlet, useGozlemNotuGosterilebilir } from "@/hooks/useGozlemNotuKenari";
import { InterruptedSessionNotice } from "@/components/domain/InterruptedSessionNotice";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { CoilParameterPanel, type BobinPanelDegerleri } from "@/components/domain/CoilParameterPanel";
import { apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { durdurmaOnaylandi, type DurdurmaYaniti } from "@/services/durdurmaTeyidi";
import { clampTherapyParams } from "@/services/therapyLimits";
import { useAppNav, type OneriSatiri, type OtomatikAlan, type OtomatikDoz } from "@/context/AppNavContext";
import { kontrolHafizasinaYaz } from "@/utils/kontrolHafizasi";
import { useAuth } from "@/context/AuthContext";
import { AiProPanel } from "@/components/domain/AiProPanel";
import { modelleriAl } from "@/components/domain/aiProProfilleri";
import { useUserMode } from "@/context/UserModeContext";
import { sessionPerson, sessionPersonLine } from "@/utils/reportIdentity";
import { EFieldBar } from "@/components/domain/EFieldBar";
import { AlanHaritasiKarti } from "@/components/domain/AlanHaritasiKarti";
import { ModulPaneli, ModulSecici } from "@/components/domain/ModulSecici";
import { PatientGate } from "@/components/domain/PatientGate";
import { ObservationNotesModal } from "@/components/domain/ObservationNotesModal";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { kipOzeti, SurusKipiSecici } from "@/components/domain/SurusKipiSecici";
import { KayitliAyarim } from "@/components/domain/KayitliAyarim";
import { bobinListesi, type Sablon } from "@/services/seansSablonlari";
import { gorunurBobinler, espEtkinMi, espSlotuGorunur, STM_BOBIN_SAYISI, stmBobiniMi, tumSlotIdleri } from "@/services/bobinGorunurlugu";
import { KendiDurdurmaIsareti } from "@/components/ui/KendiDurdurmaKontrolu";
import { akimOlcumuAcik } from "@/utils/olculenAlan";
import { hedefEtiketi } from "@/utils/seansDegerEtiketi";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { kritikMetin, useKritikDil } from "@/i18n/kritik";
import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { BildirimIzinKarti } from "@/components/bildirim/BildirimIzinKarti";
import { adVeSahip } from "@/utils/hastaKimligi";
import { bobinOlcumAlanlari } from "@/utils/kabinSensoru";
import { frequencyRangeNotice, readNumber, sessionMinutes } from "@/utils/driveInputs";
import { sessionUnverified } from "@/utils/sessionFreshness";
import { latchNotice } from "@/services/latchNotice";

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
const TABS: { key: TabKey; label: string; icon: string }[] = [
  // UX-014 (Y562 karar 9): sekme adı "Hazır ayar (literatür)"; seans MODU değeri / gösterimi "Otomatik" AYNEN (kayıt + geçmiş).
  { key: "automatic", get label() { return i18n.t("kontrol.sekme.hazirAyar"); }, icon: "🤖" },
  // SHP-12 c (a): "🎛" renkli emoji (koyu gri düğmeler) koyu zeminde görünmüyordu → metin sunumlu glif, sekme yazısının renginde.
  { key: "manual",    get label() { return i18n.t("kontrol.sekme.manuel"); },   icon: "⚙\uFE0E" },
  { key: "sablon",    get label() { return i18n.t("kontrol.sekme.kayitliAyarim"); }, icon: "★" },
  { key: "aipro",     get label() { return i18n.t("kontrol.sekme.aiPro"); },   icon: "🎯" },
];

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
/** Sunucunun "literatürde karşılığı yok, genel doz" kaynağı. */
const GENEL_DOZ = "default_wellness";

const AUTO_TARGETS = [
  "Doku İyileşmesi", "Eklem Ağrısı", "Kas Spazmı",
  "Kırık İyileşmesi", "Enflamasyon Azaltma", "Sinir Rejenerasyonu",
  "Bağ Dokusu Tamiri", "Ödem Azaltma",
];

// Hedef çipinin GÖRÜNEN adı `hedefEtiketi` (utils/seansDegerEtiketi.ts): `AUTO_TARGETS` değeri (TR) seansa / literatür aramasına GİDER → DEĞİŞMEZ.

// ─── Component ────────────────────────────────────────────────────────────────
export function ControlScreen() {
  useKritikDil(); // ACİL DURDUR yazıları (kritikMetin) dil değişince yeniden çizilir; çeviri sisteminden BAĞIMSIZ
  const { t } = useTranslation();
  const { isCompact } = useResponsive(); // yalnız sekme çubuğunun payları
  const { snapshot, telemetryStale, wsConnected, haveRealData, tanitimAcik } = useLiveData();
  // UX-101: bağlantı yokken Başlat PASİF + "önce bağlanın" (eskiden etkin görünüyordu). ACİL DURDUR her zaman etkin. Bağlantı her
  // çizimde bağlamdan okunur (geç gelen veri: bağlantı gelince düğmeler yeniden etkin).
  const baglantiYok = wsConnected === false;
  const eslesmemis = useEslesmemis(); // DA-13: eşleştirilmemiş telefonda neden ve düğme ("önce bağlanın" ne yapılacağını söylemez)
  const onceBaglanin = baglantiYok && eslesmemis ? (
    <TouchableOpacity style={styles.eslesmeSatiri} onPress={eslesmeRehberiniAc} accessibilityRole="button" testID="kontrol-eslesme">
      <Text style={styles.onceBaglanin}>{t("kabuk.baglanti.eslesmemis")}</Text>
    </TouchableOpacity>
  ) : baglantiYok ? (
    <Text style={styles.onceBaglanin} testID="kontrol-once-baglanin">{t("kontrol.ekran.onceBaglanin")}</Text>
  ) : null;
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
  // Üst çubuktaki süreyle aynı saat; canlı durum doğrulanamıyorsa kancanın kendi sayacı.
  const clock = useSessionClock();
  const shownElapsed = clock?.elapsedSec ?? elapsedSec;
  const shownRemaining = clock ? (clock.remainingSec ?? 0) : remainingSec;

  // Y212 · S-D67.11 (sahip): açılıştan SONRA başka istemcide / AI Pro'da başlatılan seans (WS'te seans YOK → VAR geçişi) kart
  // boştayken BENİMSENİR. Açılıştaki durum `/session/active`ten gelir (geçiş sayılmaz); yerel başlatma / durdurma / ACİL DURDUR
  // sürerken benimsenmez (geç gelen tik durdurulan seansı geri getirmesin). Durdur / ACİL DURDUR yolları AYNI. Kural Ana Ekran'la ORTAK.
  // INC-B-38 (1): `baslatilanAd` = bu ekrandan başlatılan seansın hayvanı (canlı durum gelene dek seansın adı budur, aşağıda).
  const [baslatilanAd, setBaslatilanAd] = useState("");
  const canliHastaAdi = snapshot.patient?.name || "";
  const seansiBenimse = useCallback((ws: ActiveTreatment) => {
    setBaslatilanAd(""); // DA-01: izlenen başka seanstır — bu ekrandan başlatılanın adı ona taşınmaz
    benimse(ws);
  }, [benimse]);
  useSeansBenimseme({
    wsSeans, hastaAdi: canliHastaAdi, baslatilanAd, isActive, seansNesli, mesgul: loading || stopping, benimse: seansiBenimse,
  });

  // AP-B1 (S-AP.1): son sekme Kontrol belleğinden — AI Pro seansı sürerken Sensörler'e gidip dönen kullanıcı AI Pro sekmesine döner
  // (eskiden ekran sökülüp "Manuel" ile açılıyordu). Bellek yoksa (sağlayıcısız çizim) eskisi gibi "Manuel".
  // UX-005: bellek varken (uygulama) ilk açılış "Hazır ayar (literatür)" — son kullanılan sekme AYNEN geri gelir; sağlayıcısız eski çizimler Manuel.
  // DA-12 (INC-M-3 (1)): araştırmada menü adı "Deney (AI Pro)" → ilk açılış AI Pro. Belleğe yalnız SEÇİLEN sekme yazılır: varsayılan yazılsaydı
  // veteriner profilinde açılan "Hazır ayar", araştırmaya geçince seçilmiş sekme sanılırdı.
  const { userMode } = useUserMode();
  /** DS-07: seans kaydına yazılacak ad (hayvan sahibinde boş) — Başlat'ın yanında yazar, seansla ve AI Pro onayıyla gider. */
  const seansiYapan = sessionPerson(userMode, session?.profile, etkinHekim);
  const [activeTab, setActiveTab] = useState<TabKey>(() =>
    kontrolHafizasi ? kontrolHafizasi.current.sekme ?? (userMode === "researcher" ? "aipro" : "automatic") : "manual");
  const sekmeSec = useCallback((sekme: TabKey) => {
    setActiveTab(sekme);
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", sekme);
  }, [kontrolHafizasi]);
  // UX-031: hasta seçmeden Başlat'a basıldı → hızlı seçim paneli (seçilince / kapatılınca kalkar).
  const [hastaIstendi, setHastaIstendi] = useState(false);
  // GA (istem 53) B3: seçili geliştirici modülü (null = PEMF cihazı); bir anda TEK modül — seçiliyken sekmeler yerine modül paneli.
  const [etkinModul, setEtkinModul] = useState<string | null>(null);
  // AI Pro hedef modelleri PROFİLE göre — tek kaynak `aiProProfilleri.MODELLER_PROFILE_GORE`
  // (sahip kararı #13: kedi araştırmacıda, fantom/petri veterinerde HİÇ görünmez).
  // ⚠️ Bazı testler `useUserMode`u yalnız `{ userMode }` ile mock'lar; liste bilinmeyen profilde
  // kediye düşer → ESKİ veteriner davranışı korunur.
  const aiProModelleri = modelleriAl(userMode);
  const aiProBaslik = aiProModelleri.includes("kedi")
    ? t("kontrol.ekran.aiProKamera")
    : t("kontrol.ekran.aiProFantomPetri");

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
    setSelectedCoils((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  }, []);

  const patientName = selectedPatient?.name || snapshot.patient?.name || "";
  // INC-B-38 (1): seans SÜRERKEN ad SEANSIN hastasıdır (canlı durum; Ana Ekran'ın INC-A-40 kuralı) — son SEÇİLEN hasta başka hayvan olabilir
  // (benimsenen seans, seans ortasında seçim). Canlı durum gelene dek yalnız BU ekrandan başlatılan seansın adı bilinir; o da yoksa ad
  // yazılmaz ("Seans sürüyor") — seçili hasta TAHMİN edilmez.
  const seansHastaAdi = canliHastaAdi || baslatilanAd;
  // BG2: "Zeytin (Ayşe) için seans sürüyor" — sahip yalnız CANLI durumdan (ad da oradansa); bilinmiyorsa yalnız ad.
  const seansHastaGorunen = canliHastaAdi ? adVeSahip(canliHastaAdi, snapshot.patient?.owner, userMode) : baslatilanAd;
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
  const baslatmaUyar = (neden: string, sonuc = t("kontrol.ekran.seansBaslamadi")) =>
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
    return elleDozBekliyor ? t("kontrol.ekran.oneriElleBekliyor", { hedef }) : t("kontrol.ekran.oneriAlinamadiElle", { hedef });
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
        platformAlert(t("kontrol.ekran.gecersizDeger"), t("kontrol.ekran.gecersizDegerGovde", { raw, key: alanAdi[key] }));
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
    emitToast(t("kontrol.ekran.seansBasladi", { ad: patientName, dk }), "success");
  };
  // UX-004: seans sürerken Başlat'ın HEMEN üstünde "<hasta> için seans sürüyor". Hazır ayar sekmesinde yanında "Seansı durdur" (kartın Durdur'uyla
  // AYNI yol — erişim artar, azalmaz); Manuel'de Durdur zaten hemen altında (bütün bobinlere STOP turu) → ikinci, farklı davranan düğme YOK.
  const seansiYapanSatiri = seansiYapan ? <Text style={styles.hint} testID="kontrol-seansi-yapan">{sessionPersonLine(userMode, seansiYapan)}</Text> : null;
  const hizliHastaSecimi = hastaIstendi && !selectedPatient?.id ? <HastaHizliSecim onKapat={() => setHastaIstendi(false)} /> : null;
  // INC-B-40 (4) · INC-A-34 (VG-1): kart ve bu satır AYNI ölçütle bayatlar — bağlantı yokken / canlı veri eskiyken "sürüyor" denmez; Durdur kalır.
  // BG96: kablo çekili ya da cihaz kilitliyken de "sürüyor" denmez.
  const seansBayat = isActive && (telemetryStale || baglantiYok || sessionUnverified(snapshot, haveRealData));
  // DA-05: bağlantı yokken ad da bayattır (o arada başka hayvanın seansı başlamış olabilir) → ad yazılmaz.
  const suruyorMetni = seansBayat
    ? (seansHastaAdi && !baglantiYok ? t("kontrol.ekran.seansSuruyorBayat", { ad: seansHastaGorunen }) : t("kontrol.ekran.seansSuruyorBayatAdsiz"))
    : (seansHastaAdi ? t("kontrol.ekran.seansSuruyor", { ad: seansHastaGorunen }) : t("kontrol.ekran.seansSuruyorAdsiz"));
  const seansSuruyorSatiri = (durdurlu: boolean) => (isActive ? (
    <View style={[styles.suruyorSatiri, seansBayat && styles.suruyorSatiriBayat]} testID="kontrol-seans-suruyor">
      <Text style={styles.suruyorMetin}>
        {suruyorMetni}
      </Text>
      {durdurlu ? (
        <TouchableOpacity style={styles.suruyorDurdur} onPress={() => void stopSession()} testID="kontrol-seans-suruyor-durdur"
          accessibilityRole="button" accessibilityLabel={t("seans.kart.durdurEtiketi")}>
          <Text style={styles.suruyorDurdurYazi}>{sessionStopping ? t("kontrol.ekran.durduruluyor") : t("kontrol.ekran.seansiDurdur")}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  ) : null);

  const handleStartAuto = async () => {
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
    if (!ok) await baslamadiUyar(t("kontrol.ekran.seansBaslatilamadi"));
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
    if (!ok) await baslamadiUyar(t("kontrol.ekran.manuelBaslatilamadi"));
    else basladiIletisi(dk);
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
        ? t("kontrol.ekran.durmusBobinSeansta", {
          bobinler: durmuslar.join(", "),
          uygula: t("kontrol.ekran.parametreleriUygula"),
          durdur: t("kontrol.panel.durdur"),
          baslat: uygulaKaynagi === "toplu" ? t("kontrol.ekran.topluBaslat") : t("kontrol.ekran.bobinAyarlariylaBaslat"),
        })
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
      platformAlert(t("kontrol.ekran.guncellenemedi"), [...kartRedleri, ...sonuc].join("\n"));
      return;
    }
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
          ? t("kontrol.ekran.uygulandiGovde", { count: surulen.length, freq: tek.frequency, duty: tek.duty, phase: tek.phase, duration: tek.durationMinutes })
          : t("kontrol.ekran.uygulandiGovdeBobinBasina", { count: surulen.length, duration: kalanDk })),
      );
    } else {
      // ⚠️ DONANIM GÜNCELLENDİ ama kayıt tazelenemedi — bu SESSİZ GEÇİLMEZ: üstteki kart
      // eski frekansı gösterir ve operatör uygulanan dozu yanlış okur.
      platformAlert(
        t("kontrol.ekran.kartTazelenemedi"),
        ekle(tek
          ? t("kontrol.ekran.kartTazelenemediGovde", { freq: tek.frequency })
          : t("kontrol.ekran.kartTazelenemediGovdeBobinBasina")),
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
    const allOk = sonuclar.every(durdurmaOnaylandi); // "hata değil" ≠ "teyit" — kural `services/durdurmaTeyidi`
    if (!allOk && istekler.length > 0) {
      // UX-001 · Y562 karar 5: teyitsiz durdurmada gözlem notu penceresi AÇILMAZ (uyarının üstünü örtüyordu). Seans SONRA kapansa
      // da (WS geç gelir) açılmasın diye bayrak; yeni seans başlayınca sıfırlanır.
      teyitsizDurdurmaRef.current = true;
      setObsSession(null);
      platformAlert(
        t("kontrol.ekran.durdurmaOnaylanamadi"),
        t("kontrol.ekran.durdurmaOnaylanamadiGovde"),
      );
    }
    } finally {
      stopRoundRef.current = false;
      setStopRound(false);
    }
  };

  // ── Seans-sonrası gözlem notu prompt'u (PyQt observation-notes) ──
  type ObsSess = {
    patientName: string; mode?: string; frequency?: number; intensity?: number; durationMinutes?: number; obsKey?: number;
    /** D1.66: notun yazılacağı seansın DB kimliği. */
    dbSessionId?: number | null;
  };
  const [obsSession, setObsSession] = useState<ObsSess | null>(null);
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
  /** UX-001: bu seansın durdurma turu teyitsiz bitti → gözlem notu sorulmaz (seans yeniden başlayınca sıfırlanır). */
  const teyitsizDurdurmaRef = useRef(false);
  /** UX-023 gizle mantığı: yapışkan "TÜM BOBİNLERİ ACİL DURDUR" görünür alandayken sayılır (kayan çubuk yalnız o zaman gizlenir). */
  const tumAcilDurdurRef = useRef<View>(null);
  const kartAcilDurdurRef = useRef<View>(null);
  // UX-001 · Y562 karar 5: ACİL DURDUR'dan sonra (mandal kurulu) gözlem notu penceresi AÇILMAZ — mandal seans kapanmadan ÖNCE de
  // SONRA da gelebilir (geç gelen veri); bekleyen not düşer, "Sıfırla" pencereyi geri getirmez. Her E-stop mandalı kurar (D1.81).
  const mandalAktif = snapshot.estopMandali?.aktif === true;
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
      setObsSession(lastSessionRef.current);
    }
    if (prevActiveRef.current && !isActive) setBaslatilanAd(""); // INC-B-38 (1): biten seansın adı sonrakine taşınmaz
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
    emitToast(kipFarki(s).length > 0 ? t("kontrol.sablon.iletiKipFarkli", kisa) : t("kontrol.sablon.iletiYuklendi", kisa), "info");
  };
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
  /** INC-A-34 (VG-2): kaydın toplam süresi (benimsemede / başlatmada kurulur; süre uzayınca ESKİ kalır — kart toplamı mutabakattan alır). */
  const kayitToplamSn = treatment?.durationSec ?? 0;

  return (
    <View style={styles.container}>
      {/* HASTA KAPISI — `soft` (2026-08-07): seçim kartı üstte durur ama EKRAN GİZLENMEZ.
          ⚠️ Sert kapı burada TEHLİKELİ olurdu: hasta seçili değilken ACİL DURDUR butonu da
          gizlenir, bobinler çalışırken operatör onlara ULAŞAMAZDI. Seansı asıl engelleyen
          şey başlatma yolundaki `requirePatient` sert kontrolüdür. */}
      <PatientGate soft seansSuruyor={isActive} secimIcerikte={userMode === "researcher" && activeTab === "aipro" && etkinModul === null}>
      {/* ── Active Session Progress ────────────────────────────── */}
      {/* DONANIM UYARISI: kart yalnız KENDİ seans state'ine (useSessionControl) bakıyordu. AI Pro,
          AI-Auto, fiziksel kontrol veya başka bir istemci bobinleri enerjileyebilir ama session_*
          yayınlamaz → `isActive` false kalır ve ekran "Seans Bekleniyor" derken hayvanın üzerinde
          bobinler çalışıyor olabilir. DashboardScreen'de bu koruma vardı, burada yoktu.
          ⚠️ L1-7.10 · İG-6.11 (a): bant WS'te AKTİF seans varken (başka istemci / AI Pro başlattı; kart yalnız açılışta
          `/session/active` okur) "seans bağlamı dışında" diyordu — YANLIŞ. O durumda metin AKTİF SEANS'ı söyler. Yalnız METİN
          değişir: bandın görünme koşulu, ACİL DURDUR ve kartın Durdur yolu AYNI. Kapı: ControlScreen.L1_7_10.seansKartDisinda.test.tsx */}
      {!isActive && hardwareRunningOutOfSession && (
        <View style={styles.hwWarnBanner}>
          <Text style={styles.hwWarnText}>
            {wsSeans
              ? t("kontrol.ekran.seansKartDisinda", { count: runningCount })
              : t("kontrol.ekran.donanimCalisiyor", { count: runningCount })}
          </Text>
        </View>
      )}
      {/* UX-005 (+099): seans YOKKEN boş "Seans Bekleniyor" kartı çizilmez — sekmeler hasta kartının hemen altında. */}
      {isActive ? (
      <View testID="kontrol-seans-karti">
      <SessionProgressCard
        isActive={isActive}
        mode={treatment?.mode ?? "Sistem Hazır"}
        elapsedSec={shownElapsed}
        remainingSec={shownRemaining}
        paused={clock?.ticking === false}
        // INC-A-34 (VG-2, D1.70): seans ortasında süre değişince toplam mutabakattan (geçen + kalan); süresiz / kapalıyken kaydın değeri.
        durationSec={isActive && kayitToplamSn > 0 ? shownElapsed + shownRemaining : kayitToplamSn}
        frequencyHz={treatment?.frequencyHz ?? 0}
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
        // KT1b (Y402): hangi Başlat düğmesiyle başladı (Toplu Başlat / Bobin Ayarlarıyla Başlat); bilinmiyorsa satır yok.
        baslatmaTuru={treatment?.baslatmaTuru ?? null}
        hedef={treatment?.hedef ?? null}
        onStop={stopSession}
        onEmergencyStop={emergencyStop}
        loading={sessionStopping}
        stopping={stopping}
        // INC-A-34 (VG-1): soket kopunca / eşleşme düşünce (SHP-6 canlı durumu boşaltır, `telemetryStale` de false olur) kart BAYAT — nabız
        // atan "AKTİF SEANS" kalmaz (UX-101). Kart ve ACİL DURDUR'u yerinde kalır (durdurma erişimi azaltılmaz).
        stale={seansBayat}
        acilDurdurRef={kartAcilDurdurRef}
      />
      </View>
      ) : null}
      {/* UX-001 (+087): gözlem notu satırı — güvenlik koşulları penceresiyle AYNI (durdurma turu yok · `useGozlemNotuGosterilebilir`: teyitsiz
          durdurmada, mandalda, enerjili bobinde, canlı seansta YOK). Atla = not sorulmaz (pencerenin "Atla"sıyla aynı). */}
      {obsSession !== null && acikNot !== obsSession && !stopRound && gozlemGosterilebilir ? (
        <View style={styles.gozlemSatiri} testID="kontrol-gozlem-satiri">
          <TouchableOpacity style={styles.gozlemSatirAc} onPress={() => setAcikNot(obsSession)} testID="kontrol-gozlem-satiri-ac"
            accessibilityRole="button">
            <Text style={styles.gozlemSatirYazi}>{userMode === "researcher" ? t("hasta.gozlem.satirAcNumune") : t("hasta.gozlem.satirAc")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.gozlemSatirAtla} onPress={() => setObsSession(null)} testID="kontrol-gozlem-satiri-atla"
            accessibilityRole="button" accessibilityLabel={t("hasta.gozlem.satirAtla")}>
            <Text style={styles.gozlemSatirAtlaYazi}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {/* BG79 · Y777: elektrik kesintisinde yarıda kalan seansın tek satırı (Ana Ekran'la aynı bileşen; kimliksizken adsız). */}
      <InterruptedSessionNotice idle={!isActive && !hardwareRunningOutOfSession && !tanitimAcik} connected={wsConnected} profile={userMode} showName={!!operatorEmail} />
      {/* UX-023 gizle mantığı: kartın ACİL DURDUR'u (yalnız etkin seans kartında çizilir) görünür alandayken de kayan çubuk gizlenir. */}
      {isActive && <KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />}

      {/* CANLI E-ALANI (2026-08-06): yalnız analiz bağlamı + aktif seans varken görünür;
          aksi halde bileşen kendini render ETMEZ (bkz. EFieldBar). */}
      <EFieldBar />

      {/* ── ACİL DURDUR — sekme İÇERİĞİNDEN ÖNCE ────────────────────────────────
          ⚠️ HASTA GÜVENLİĞİ [ekranB-2, 2026-09-04]: bu düğme sayfanın SONUNDAYDI; Manuel
          sekmesinde 8 bobin kartının altında ~3000 px derinde kalıyordu. Kayan
          `GlobalEmergencyStop` bunu telafi ediyor sanılıyordu ama o da yalnız
          `running || activeTreatment` iken çizilir ve STM çevrimdışıyken bobin durumu
          BİLİNMEDİĞİ için gizleniyordu. Düğme artık sekme çubuğunun ÜSTÜNDE: hangi sekme
          açık olursa olsun, kaydırmadan erişilir. AŞAĞI TAŞIMA. */}
      <TouchableOpacity ref={tumAcilDurdurRef} style={[styles.emergencyBtn, YAPISKAN_ACIL_DURDUR]} onPress={emergencyStop}
        testID="kontrol-acil-durdur-tum"
        accessibilityRole="button"
        accessibilityLabel={kritikMetin("guvenlik.acilDurdur.tumBobinlerEtiketi")}
        accessibilityHint={kritikMetin("guvenlik.acilDurdur.erisimIpucu")}>
        <Text style={styles.emergencyBtnText} numberOfLines={2} adjustsFontSizeToFit>{kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme")}</Text>
      </TouchableOpacity>
      {/* D1.E02 · A-51: bu düğme ÇİZİLDİĞİ sürece kayan ACİL DURDUR gizlenir; ekran çökerse işaret de sökülür.
          UX-023 gizle mantığı (G5-K SESSİZ ölçü, yan telefon 800 × 360): hasta + seans kartı düğmeyi görünür alanın altına itiyordu →
          işaret YALNIZ düğme görünür alandayken sayılır (UX-098 yöntemi); seans kartının ACİL DURDUR'u da kendi işaretini taşır. */}
      <KendiDurdurmaIsareti hedef={tumAcilDurdurRef} />
      {/* Y306 (madde 6): kabin sensörü (MLX) AYRI kart — ACİL DURDUR'un ALTINDA (yeri değişmez). */}
      <KabinSensoruKarti />

      {/* GA (istem 53) B3: geliştirici modülü seçicisi — ACİL DURDUR düğmesinin ARKASINDA (düğmenin yeri DEĞİŞMEZ); modüller gizliyken
          (varsayılan, Y299) hiç çizilmez. Modül seçiliyken PEMF sekmeleri yerine modülün paneli. */}
      <ModulSecici etkin={etkinModul} onSec={setEtkinModul} />
      {etkinModul !== null && <ModulPaneli kimlik={etkinModul} />}

      {/* ── Tab bar ───────────────────────────────────────────── */}
      {etkinModul === null && (
      <View style={styles.tabBar}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, isCompact && styles.tabDar, isCompact && tab.key === "automatic" && styles.tabUzunAd, activeTab === tab.key && styles.tabActive]}
            onPress={() => sekmeSec(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab.key }}
            accessibilityLabel={tab.label}
            testID={`kontrol-sekme-${tab.key}`}
          >
            <Text style={[styles.tabIcon, styles.tabLabel, activeTab === tab.key && styles.tabLabelActive, styles.tabIconBoyut]}>{tab.icon}</Text>
            {/* SHP-13 (SESSİZ ölçü 22-12): web `adjustsFontSizeToFit` uygulamaz → tek satırda "Hazır ayar (literatür)" 360'ta kesikti. */}
            <Text style={[styles.tabLabel, activeTab === tab.key && styles.tabLabelActive]} numberOfLines={2} adjustsFontSizeToFit>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      )}

      {/* ── TAB: Otomatik ─────────────────────────────────────── */}
      {etkinModul === null && activeTab === "automatic" && (
        <View style={styles.section}>
          <SectionTitle text={t("kontrol.ekran.otomatikBaslik")} />
          <Text style={styles.hint}>
            {t("kontrol.ekran.otomatikAciklama")}
          </Text>

          <FormLabel text={t("kontrol.ekran.seansHedefi")} />
          <View style={styles.targetGrid}>
            {AUTO_TARGETS.map((hedef, i) => (
              <TouchableOpacity
                key={hedef}
                style={[styles.targetChip, autoTarget === hedef && styles.targetChipActive]}
                onPress={() => applyAutoPreset(hedef)}
                accessibilityRole="button"
                accessibilityState={{ selected: autoTarget === hedef }}
                testID={`kontrol-hedef-${i}`}
              >
                <Text style={[styles.targetChipText, autoTarget === hedef && styles.targetChipTextActive]}>
                  {hedefEtiketi(t, hedef)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* DA-07: doz alanları hedef seçilince gelir (öneri uçuştayken de yazılabilir). */}
          {autoTarget !== "" && (
            <View style={styles.paramRow}>
              <ParamField label={t("kontrol.panel.frekansHz")} value={autoFreq} onChangeText={elleDegis("freq", setAutoFreq)} />
              <ParamField label={t("kontrol.panel.dutyYuzde")} value={autoDuty} onChangeText={elleDegis("duty", setAutoDuty)} />
              {/* ⚠️ DENETİM 2026-08-09 (Tier 2): bu değer CİHAZA GÖNDERİLMEZ. STM binary paketi
                  (duty/phase/freq/duration) ve ESP MQTT komutu (freq/duty/phase/duration) mT alanı
                  TAŞIMAZ — girilen sayı yalnız kayda yazılır. Etiket bunu söylemezse operatör
                  yoğunluğu ayarladığını sanır ve gerçek doz beklediğinden farklı olur.
                  Gerçek çözüm firmware'dedir (paketi genişlet + osiloskopla doğrula). */}
              <ParamField label={t("kontrol.ekran.yogunlukKayit")} value={autoIntensity}
                onChangeText={elleDegis("intensity", setAutoIntensity)} />
              <ParamField label={t("kontrol.panel.sureDk")} value={autoDuration} onChangeText={elleDegis("duration", setAutoDuration)}
                hata={autoDuration.trim() !== "" && sessionMinutes(autoDuration) === null ? t("kontrol.ekran.sureOlmaz") : null} />
            </View>
          )}
          {autoLoading && <Text style={styles.hint}>{t("kontrol.ekran.literaturAliniyor")}</Text>}
          {/* INC-B-46 (1): her hata kolunda (ağ hatasında apiClient ileti GÖSTERMEZ) — hangi hedef alınamadı, hangisi seçili kaldı.
              INC-B-48 (3): elle değer varsa "değişmedi" denmez; yazılmayan alanların önceki değerde kaldığı söylenir. */}
          {oneriSatiri !== null && (
            <Text style={styles.kaynakUyari} testID="kontrol-oneri-alinamadi" accessibilityLiveRegion="polite">
              {oneriMetni(oneriSatiri)}
            </Text>
          )}
          {oneriSatiri !== null && oneriSatiri.hedef !== autoTarget && (
            <TouchableOpacity style={styles.elleSec} onPress={() => elleDozlaSec(oneriSatiri.hedef)} accessibilityRole="button" testID="kontrol-oneri-elle-sec">
              <Text style={styles.elleSecYazi}>{t("kontrol.ekran.oneriElleSec", { hedef: hedefEtiketi(t, oneriSatiri.hedef) })}</Text>
            </TouchableOpacity>
          )}
          {/* Denetim #01: doz kaynağı görünür olmalı. "default_wellness" = seçilen hedefin
              literatürde karşılığı yok, genel dozla devam ediliyor — operatör bunu bilmeli. */}
          {!autoLoading && autoKaynak === GENEL_DOZ && (
            <Text style={styles.kaynakUyari}>
              {t("kontrol.ekran.literaturYok")}
            </Text>
          )}
          {!autoLoading && autoKaynak === "literature_exact" && (
            <Text style={styles.kaynakBilgi}>{t("kontrol.ekran.literaturUygulandi")}</Text>
          )}
          {/* UX-014: kısmi eşleşme de söylenir (eskiden hiçbir satır yoktu); kanıt düzeyi yalnız sunucu verirse. */}
          {!autoLoading && autoKaynak === "literature_partial" && (
            <Text style={styles.kaynakBilgi}>{t("kontrol.ekran.literaturKismi")}</Text>
          )}
          {!autoLoading && autoKanit !== null && (
            <Text style={styles.kaynakBilgi}>
              {t("kontrol.ekran.kanitDuzeyi", {
                duzey: autoKanit === "high" ? t("kontrol.ekran.kanit.high")
                  : autoKanit === "medium" ? t("kontrol.ekran.kanit.medium") : t("kontrol.ekran.kanit.low"),
              })}
            </Text>
          )}

          <CoilSelector coils={coils} selected={selectedCoils} onToggle={toggleCoil} stmConnected={isStmConnected} gorunur={gorunurBobinler} />

          {onceBaglanin}
          {/* DA-07: kapalı Başlat'ın nedeni hemen üstünde. */}
          {autoLoading || isActive || baglantiYok || !dozBos ? null : (
            <Text style={styles.onceBaglanin} testID="kontrol-once-hedef">
              {autoTarget === "" ? t("kontrol.ekran.onceHedefSecin") : t("kontrol.ekran.bosAlanlariDoldurun")}
            </Text>
          )}
          {hizliHastaSecimi}
          {seansiYapanSatiri}
          {seansSuruyorSatiri(true)}
          {/* INC-D-75 (1): öneri uçuştayken alanlar ÖNCEKİ hedefin dozunu gösterir → YALNIZ bu Başlat yanıtı bekler (durdurma ASLA; Manuel kendi
              değerleriyle sürer). Nedeni yukarıda: "Literatür önerisi alınıyor…". */}
          <StartButton
            label={t("kontrol.ekran.otomatikBaslat")}
            onPress={handleStartAuto}
            disabled={isActive || loading || baglantiYok || autoLoading || elleDozBekliyor || dozBos}
            testID="kontrol-otomatik-baslat"
          />
        </View>
      )}

      {/* ── TAB: Manuel ───────────────────────────────────────── */}
      {etkinModul === null && activeTab === "manual" && (
        <View style={styles.section}>
          <SectionTitle text={t("kontrol.ekran.manuelBaslik")} />
          {yuklenen !== null && !isActive ? (
            <View style={styles.sablonSatiri} testID="kontrol-sablon-yuklendi">
              <View style={styles.sablonSatirMetin}>
                <Text style={styles.suruyorMetin} accessibilityLiveRegion="polite">
                  {t("kontrol.sablon.yuklendi", { ad: yuklenen.ad, dugme: baslatDugmesi(yuklenen) })}
                </Text>
                {kipiFarkli.length > 0 ? (
                  <Text style={styles.kaynakUyari}>{t("kontrol.sablon.kipFarkli", { liste: bobinListesi(kipiFarkli) })}</Text>
                ) : null}
              </View>
              <TouchableOpacity style={styles.gozlemSatirAtla} onPress={() => setYuklenen(null)} testID="kontrol-sablon-yuklendi-kapat"
                accessibilityRole="button" accessibilityLabel={t("ortak.kapat")}>
                <Text style={styles.gozlemSatirAtlaYazi}>✕</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Master controls */}
          <View style={styles.masterCard}>
            <Text style={styles.masterTitle}>{t("kontrol.ekran.topluUygulama")}</Text>
            {/* UX-006 (Y684 a): üstte Frekans · Süre; duty / faz "Gelişmiş ▸" altında — katlıyken başlık DEĞERLERİ söyler (görünmeyen değerle
                sürüş olmaz). DUTY / FREKANS SINIRI EKLENMEZ (yalnız yerleşim). DA-10 (INC-A-44): sürüş kipi de bu katın altında. */}
            <View style={styles.paramRow}>
              <ParamField label={t("kontrol.panel.frekansHz")} value={masterFreq} onChangeText={setMasterFreq} varsayilan="100" />
              <ParamField label={t("kontrol.panel.sureDk")} value={masterDuration} onChangeText={setMasterDuration}
                hata={masterDk === null ? t("kontrol.ekran.sureOlmaz") : null} />
            </View>
            <TouchableOpacity style={styles.gelismisBaslik} onPress={gelismisDegistir} testID="kontrol-gelismis"
              accessibilityRole="button" accessibilityState={{ expanded: gelismisAcik }}>
              <Text style={styles.gelismisYazi}>
                {gelismisAcik ? t("kontrol.ekran.gelismisAcik") : t("kontrol.ekran.gelismisKapali", { duty: masterDuty.trim() || "25", faz: masterPhase.trim() || "0", kip: kipOzeti(coils) }) /* boş alan → Başlat'ın kullandığı varsayılan */}
              </Text>
            </TouchableOpacity>
            {gelismisAcik ? (
              <View style={styles.paramRow} testID="kontrol-gelismis-icerik">
                <ParamField label={t("kontrol.panel.dutyYuzde")} value={masterDuty} onChangeText={setMasterDuty} varsayilan="25" />
                <ParamField label={t("kontrol.panel.fazDerece")} value={masterPhase} onChangeText={setMasterPhase} varsayilan="0" />
              </View>
            ) : null}
            {/* Sürüş kipi TOPLU panelde: bobin başına kip seçilir ama tek bir pakette
                gider (protokolde tek maske alanı var) → tek yer, tek kaynak. Seans
                aktifken kilitli: koşan sürüşün kipini ortasında değiştirmek doz
                tanımını bozar. DA-10: katlıyken seçilen kip başlıkta yazar; kart başka kiple sürüyorsa uyarı katlıyken de görünür. */}
            <SurusKipiSecici coils={coils} stmConnected={isStmConnected} disabled={isActive} katli={!gelismisAcik} />
            <CoilSelector coils={coils} selected={selectedCoils} onToggle={toggleCoil} stmConnected={isStmConnected} gorunur={gorunurBobinler} />
            {/* KT1b (Y402): İKİ Başlat — adı, rengi ve ikonu ayrı; altında NE ile sürdüğünü söyleyen satır (Düğme etiketi gerçeği
                söylesin). İkisi de TEK `/session/start` (tek paket, aynı an); seans kartı hangisiyle başladığını yazar. */}
            {onceBaglanin}
            {hizliHastaSecimi}
            {seansiYapanSatiri}
            {seansSuruyorSatiri(false)}
            <View style={styles.manualBtnRow} testID="kontrol-baslat-satiri">
              <View style={styles.manualBtnHucre} testID="kontrol-baslat-hucre">
                <StartButton
                  label={t("kontrol.ekran.topluBaslat")}
                  onPress={handleStartToplu}
                  disabled={isActive || loading || baglantiYok}
                  testID="kontrol-toplu-baslat"
                />
                <Text style={styles.hint}>{t("kontrol.ekran.topluBaslatIpucu")}</Text>
              </View>
              <View style={styles.manualBtnHucre} testID="kontrol-baslat-hucre">
                <StartButton
                  label={t("kontrol.ekran.bobinAyarlariylaBaslat")}
                  onPress={handleStartBobin}
                  disabled={isActive || loading || baglantiYok}
                  color="#7c3aed"
                  testID="kontrol-bobin-ayarlariyla-baslat"
                />
                <Text style={styles.hint}>{t("kontrol.ekran.bobinAyarlariylaBaslatIpucu")}</Text>
              </View>
            </View>
            <View style={styles.manualBtnRow} testID="kontrol-durdur-satiri">
              {/* PARAMETRE GÜNCELLE — yalnız donanım ÇALIŞIRKEN görünür.
                  ⚠️ Seans kapalıyken göstermek anlamsız (güncellenecek sürüş yok) ve
                  operatörü "başlat" ile karıştırırdı. */}
              {hardwareRunningOutOfSession && (
                <View style={styles.manualBtnHucre}>
                  <StartButton
                    label={t("kontrol.ekran.parametreleriUygula")}
                    onPress={handleParametreGuncelle}
                    disabled={loading}
                    color="#0ea5e9"
                  />
                  {/* KT1b (Y402): Uygula'nın KAYNAĞI — seansı başlatan düğmeyle aynı (toplu → üst satır, bobin → kartlar). */}
                  <Text style={styles.hint} testID="kontrol-uygula-kaynagi">
                    {uygulaKaynagi === "toplu" ? t("kontrol.ekran.uygulaKaynakToplu") : t("kontrol.ekran.uygulaKaynakBobin")}
                  </Text>
                </View>
              )}
              <View style={styles.manualBtnHucre} testID="kontrol-durdur-hucre">
                {/* ⚠️ D1.82 · Y47 (sahip): durdurma kontrolü HİÇBİR istek sürerken kilitlenmez. Eskiden
                    `disabled={loading}` idi: `/session/start` askıdayken (≤ 8 sn) Durdur basılamıyordu (ölçüldü).
                    Etiket, sessizce yutulan dokunuş yerine geri bildirim verir. */}
                <StartButton
                  label={stopRound ? t("kontrol.ekran.durduruluyor") : t("kontrol.panel.durdur")}
                  onPress={handleStopManual}
                  disabled={false}
                  color="#ef4444"
                />
              </View>
            </View>
          </View>

          {/* ── BOBİNLER (1–7) — FAZ 4, sahip kararı 2026-09-10 ──────────────────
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
              "ölçüm yok" (—) gösterir. Bilinçli. */}
          <Text style={styles.subTitle}>
            {espSlotuGorunur(coils) ? t("kontrol.ekran.bobinler18") : t("kontrol.ekran.bobinler17")}
          </Text>
          <ResponsiveGrid minItemWidth={320}>
            {gorunurBobinler(coils).map((coil) => (
              <CoilParameterPanel
                key={coil.id}
                coilId={coil.id}
                // INC-A-5 (UX-101): bağlantı yokken kartın durumu bilinmez → "bağlı değil" (Başlat + girişler pasif; DURDUR panelde bundan BAĞIMSIZ).
                connected={isCoilConnected(coil) && !baglantiYok}
                cihazBaglantisiYok={baglantiYok}
                eslesmemis={eslesmemis}
                running={coil.running}
                objectTemp={coil.objectTemp}
                frequencyHz={coil.frequencyHz}
                dutyCycle={coil.dutyCycle}
                dutyEtkin={coil.dutyEtkin}
                fazDerece={coil.phase}
                onDegerler={panelDegeriniKaydet}
                onBaslatmaUcusta={bobinUcusu}
                baslangicAl={kartBaslangici}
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
                // TE-14 (f): kilitli kart nedenini ve gerçek yolu (düğme adlarıyla) yazar; kaynak her çizimde seanstan okunur.
                kilitNedeni={uygulaKaynagi === "toplu"
                  ? t("kontrol.ekran.kartKilidiToplu", { toplu: t("kontrol.ekran.topluBaslat"), uygula: t("kontrol.ekran.parametreleriUygula") })
                  : t("kontrol.ekran.kartKilidiBobin", { uygula: t("kontrol.ekran.parametreleriUygula") })}
              />
            ))}
          </ResponsiveGrid>
        </View>
      )}

      {/* ── TAB: Kayıtlı ayarım (SHP-24) ──────────────────────── */}
      {etkinModul === null && activeTab === "sablon" && (
        <KayitliAyarim manuel={sablonGirdisi} kartlariAl={() => ({ ...panelDegerleriRef.current })} seansSuruyor={isActive}
          baglantiYok={baglantiYok} onYukle={sablonYuklendi} research={userMode === "researcher"} />
      )}

      {/* ── TAB: AI ───────────────────────────────────────────── */}
      {/* ── TAB: AI Pro ───────────────────────────────────────── */}
      {etkinModul === null && activeTab === "aipro" && (
        <View style={styles.section}>
          <SectionTitle text={aiProBaslik} />
          <AiProPanel
            patientName={patientName}
            secilebilirModeller={aiProModelleri}
            kullaniciKipi={userMode || ""}
            sessionPerson={seansiYapan}
          />
        </View>
      )}

      {/* GA (istem 53): CANLI ALAN HARİTASI — varsayılan KAPALI, sekme içeriğinin ALTINDA (ACİL DURDUR'un yeri DEĞİŞMEZ); yalnız
          gösterim, açıkken sunucuya abone olur. */}
      <AlanHaritasiKarti />

      {/* SHP-22 (Y554) · INC-D-81 (1): bildirim izni seanstan ÖNCE ya da BİTİNCE — sürüşte telefonun izin penceresi ACİL DURDUR'u örterdi (Y221).
          DA-24 (INC-D-83 PUI-1): sayfanın SONUNDA — kart bağlantıyla / seansla gelip gidince üstündeki Başlat / Durdur düğmeleri kaymaz.
          DA-25 (GUV-3 / TD-3): tek bobinin Başlat'ı uçuştayken de çizilmez. */}
      {isActive || loading || stopping || ucustakiBobinler.size > 0 ? null : <BildirimIzinKarti seansEkrani />}

      {/* Gözlem notu modalı seans BİTİNCE otomatik açılır ve tam ekranı kaplar → o sırada donanım
          hâlâ enerjiliyse (yerel sayaç bitti ama backend/bobin durmadıysa) ACİL DURDUR'a erişimi
          kapatıyordu. Bobin çalışırken modalı AÇMA; önce durdurma erişimi kalsın, not sonra alınır.
          UX-001: durdurma turu sürerken (bobin STOP'larının teyidi gelmeden) de AÇMA — teyitsiz biterse hiç açılmaz. */}
      <ObservationNotesModal
        // INC-G1-5: mandal kuruluyken pencere HİÇBİR karede görünmez (etki kapatana dek bir kare yanıp sönüyordu).
        visible={obsSession !== null && acikNot === obsSession && !stopRound && gozlemGosterilebilir}
        session={obsSession}
        onClose={() => setObsSession(null)}
        numune={userMode === "researcher"}
      />
      </PatientGate>
    </View>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function SectionTitle({ text }: { text: string }) {
  return <Text style={styles.sectionTitle}>{text}</Text>;
}

function FormLabel({ text }: { text: string }) {
  return <Text style={styles.formLabel}>{text}</Text>;
}

function ParamField({
  label, value, onChangeText, varsayilan, hata = null,
}: {
  label: string; value: string; onChangeText: (v: string) => void;
  /** Kutu boş bırakılırsa sürülecek değer — kutuda soluk yazar (BG78: boş kutu sessizce varsayılana dönmez). */
  varsayilan?: string;
  /** Olmaz değerin nedeni — kutunun hemen altında. */
  hata?: string | null;
}) {
  return (
    <View style={styles.paramField}>
      <Text style={styles.paramFieldLabel}>{label}</Text>
      {/* TR klavyede ondalık ayırıcı VİRGÜLDÜR. `parseFloat("1,5")` → 1 döndüğü için "1,5 mT"
          yazan operatör sessizce 1 mT ile seans başlatıyordu. Girişte virgülü noktaya çevir
          (ekranda da düzeltilmiş görünür → operatör ne gönderdiğini görür).
          `keyboardType="decimal-pad"`: iOS'ta "numeric" ondalık tuşu göstermiyordu. */}
      <TextInput
        style={[styles.paramFieldInput, hata !== null && styles.paramFieldInputHatali]}
        value={value}
        onChangeText={(v) => onChangeText(v.replace(",", "."))}
        keyboardType="decimal-pad"
        placeholder={varsayilan}
        placeholderTextColor={colors.textMuted}
        selectTextOnFocus
        accessibilityLabel={label}
      />
      {hata !== null ? (
        <Text style={styles.paramFieldHata} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="kontrol-kutu-hatasi">{hata}</Text>
      ) : null}
    </View>
  );
}

function CoilSelector({
  coils, selected, onToggle, stmConnected, gorunur,
}: {
  coils: CoilStatus[];
  selected: Set<number>;
  onToggle: (id: number) => void;
  stmConnected: boolean;
  /** Ekranın geri kalanıyla AYNI görünürlük kuralı (tek kaynak) — bkz. `gorunurBobinler`. */
  gorunur: (liste: CoilStatus[]) => CoilStatus[];
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.coilSelector}>
      <Text style={styles.formLabel}>{t("kontrol.ekran.bobinSecimi")}</Text>
      <View style={styles.coilSelectorGrid}>
        {/* Faz 4: 7 fiziksel STM bobini. Slot 8 (ESP) YALNIZ ortaya çıkınca listelenir —
            `gorunur` süzgeci ekranın geri kalanıyla AYNI kuralı uygular, yoksa seçilemeyen
            ama çizilen (ya da çizilen ama seçilemeyen) bir bobin olurdu.
            Yedek liste 7 üretir: hiç snapshot yokken ESP'nin varlığı BİLİNMEZ. */}
        {(coils.length > 0
          ? gorunur(coils)
          : Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => ({ id: i + 1, connected: false, running: false }))
         ).map((c) => {
          const connected = stmBobiniMi(c.id) ? stmConnected : Boolean(c.connected);
          return (
            <TouchableOpacity
              key={c.id}
              style={[
                styles.coilSelectorBtn,
                selected.has(c.id) && styles.coilSelectorBtnActive,
                !connected && styles.coilSelectorBtnOffline,
              ]}
              onPress={() => onToggle(c.id)}
              // ⚠️ [S3 adım 6 / ekranB-15] hitSlop ≤ gap/2. Eski 8 px tampon + 4 px ızgara boşluğu
              // ile komşu kutuların dokunma alanları ÜST ÜSTE biniyordu: aralığa yapılan dokunuş
              // sağdaki bobine gidiyor, operatör YANLIŞ BOBİNİ seansa sokabiliyordu.
              hitSlop={touch.slopFor(spacing.sm)}
              accessibilityRole="button"
              accessibilityState={{ selected: selected.has(c.id) }}
              accessibilityLabel={t("kontrol.ekran.bobinSecimEtiketi", { id: c.id, secim: selected.has(c.id) ? t("kontrol.ekran.secili") : t("kontrol.ekran.seciliDegil"), baglanti: connected ? t("kontrol.ekran.cevrimici") : t("kontrol.ekran.cevrimdisi") })}
            >
              <Text style={[styles.coilSelectorText, selected.has(c.id) && styles.coilSelectorTextActive]}>
                {c.id}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function StartButton({
  label, onPress, disabled, color = "#22c55e", testID,
}: {
  label: string; onPress: () => void; disabled: boolean; color?: string; testID?: string;
}) {
  return (
    <TouchableOpacity
      style={[styles.startBtn, { backgroundColor: color }, disabled && styles.startBtnDisabled]}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
    >
      {/* INC-A-14 / Y222: satır sınırı YOK — dar ekranda / büyük yazıda metin sarar, kırpılmaz. */}
      <Text style={styles.startBtnText}>{label}</Text>
    </TouchableOpacity>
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
const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı veriyor (mobil rs(160)+güvenli
    // alan / masaüstü rs(84)); ekranın kendi dolgusu üstüne binip ~200 px ölü alan bırakıyordu.
    width: "100%",
    maxWidth: layoutMax.icerik,
    alignSelf: "center",
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#0f172a",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.sm,
    borderRadius: 10,
    gap: 2,
    minHeight: touch.min, // UX-076: 34 px idi
  },
  // SHP-24: dört sekme 360 px'e eşit paylarla sığmıyordu ("Hazır ayar (literatür)" kesikti) — uzun adlı sekme daha geniş, yan boşluk dar.
  tabDar: { paddingHorizontal: spacing.xs },
  tabUzunAd: { flex: 1.6 },
  tabActive: { backgroundColor: "#1e3a5f" },
  tabIcon: { fontSize: rf(18) },
  tabIconBoyut: { fontSize: rf(18), fontWeight: "400" }, // yazı rengini alır, boyutu simge boyu (SHP-12 c (a))
  tabLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600", textAlign: "center" },
  tabLabelActive: { color: colors.primary, fontWeight: "700" },

  section: { gap: spacing.md },
  sectionTitle: {
    color: colors.text,
    fontSize: typography.subtitle,
    fontWeight: "700",
  },
  subTitle: {
    color: colors.textMuted,
    fontSize: typography.body,
    fontWeight: "600",
    marginTop: spacing.xs,
  },
  hint: {
    color: colors.textMuted,
    fontSize: typography.small,
    lineHeight: rf(20),
  },
  // Doz kaynağı rozetleri (denetim #01) — sessiz düşüşü görünür kılar.
  kaynakUyari: {
    color: colors.warning,
    fontSize: typography.small,
    lineHeight: rf(20),
    marginTop: spacing.xs,
  },
  kaynakBilgi: {
    color: colors.textMuted,
    fontSize: typography.small,
    lineHeight: rf(20),
    marginTop: spacing.xs,
  },
  formLabel: {
    color: colors.textMuted,
    fontSize: typography.small,
    fontWeight: "700",
    marginBottom: spacing.xs,
  },
  targetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  targetChip: {
    backgroundColor: "#1e293b",
    borderRadius: 20,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    minHeight: touch.min, // UX-076 (R4a16-TD-3): 25 px idi, ölçüt ≥ 44
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#334155",
  },
  targetChipActive: {
    backgroundColor: "#1d4ed8",
    borderColor: "#3b82f6",
  },
  targetChipText: { color: colors.textMuted, fontSize: typography.small },
  targetChipTextActive: { color: "#fff", fontWeight: "700" },

  paramRow: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  // [S1/ekranB-12] Tavan ÖLÇEKSİZ: PC'de rs() ile çarpılırsa 260 px kabul ölçütü aşılır.
  paramField: { flex: 1, minWidth: rs(140), maxWidth: layoutMax.alan },
  paramFieldLabel: { color: colors.textMuted, fontSize: rf(11), fontWeight: "600", marginBottom: 4 },
  paramFieldHata: { color: colors.warning, fontSize: typography.small, fontWeight: "700", marginTop: 4 },
  paramFieldInputHatali: { borderColor: colors.warning },
  paramFieldInput: {
    backgroundColor: "#1e293b",
    borderRadius: 8,
    padding: spacing.sm,
    color: colors.text,
    fontSize: typography.body,
    fontWeight: "700",
    borderWidth: 1,
    borderColor: "#334155",
    textAlign: "center",
  },

  masterCard: {
    backgroundColor: "#0f172a",
    borderRadius: 14,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: "#1e3a5f",
    gap: spacing.md,
  },
  masterTitle: { color: colors.text, fontWeight: "700", fontSize: typography.body },

  coilGrid: { gap: spacing.sm },

  coilSelector: { gap: spacing.xs },
  // Boşluk 4 → 8: hitSlop kuralının ön koşulu (4 px boşlukta güvenli tampon 2 px kalırdı).
  coilSelectorGrid: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  coilSelectorBtn: {
    // Ölçekle AŞAĞI inmez: 320 px'te rs(40) = 34 px'ti (erişilebilirlik tabanı 44).
    width: touch.min,
    height: touch.min,
    borderRadius: 10,
    backgroundColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#334155",
  },
  // Seçili durum yalnız RENKLE anlatılmıyor: çerçeve kalınlığı da değişiyor (renk körlüğü).
  coilSelectorBtnActive: { backgroundColor: "#1d4ed8", borderColor: "#3b82f6", borderWidth: 2 },
  coilSelectorBtnOffline: { opacity: 0.4 },
  coilSelectorText: { color: colors.textMuted, fontWeight: "700" },
  coilSelectorTextActive: { color: "#fff" },

  startBtn: {
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
    marginTop: spacing.xs,
  },
  startBtnDisabled: { opacity: 0.4 },
  // UX-006: "Gelişmiş ▸" başlığı (≥ dokunma hedefi)
  gelismisBaslik: { minHeight: touch.min, justifyContent: "center" },
  gelismisYazi: { color: colors.primary, fontSize: typography.body, fontWeight: "700" },
  // UX-001: isteğe bağlı gözlem notu satırı (≥ dokunma hedefi)
  gozlemSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border,
    backgroundColor: "#0f172a" },
  gozlemSatirAc: { flex: 1, minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md },
  gozlemSatirYazi: { color: colors.text, fontSize: typography.body, fontWeight: "600" },
  gozlemSatirAtla: { minHeight: touch.min, minWidth: touch.min, alignItems: "center", justifyContent: "center" },
  gozlemSatirAtlaYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
  // SHP-24: "yüklendi — seans BAŞLAMADI" satırı
  sablonSatiri: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, padding: spacing.sm, borderRadius: 10, borderWidth: 1,
    borderColor: colors.primary, backgroundColor: "#0f172a" },
  sablonSatirMetin: { flex: 1, gap: spacing.xs },
  // UX-004: seans sürerken Başlat'ın üstündeki durum satırı + Durdur (≥ dokunma hedefi)
  suruyorSatiri: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, padding: spacing.sm,
    borderRadius: 10, borderWidth: 1, borderColor: colors.success, backgroundColor: "#052e1a" },
  suruyorSatiriBayat: { borderColor: colors.warning, backgroundColor: "#2a1f05" },
  suruyorMetin: { flex: 1, minWidth: 160, color: colors.text, fontSize: typography.body, fontWeight: "700" },
  suruyorDurdur: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: 10, backgroundColor: "#ef4444" },
  elleSec: { minHeight: touch.min, justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  elleSecYazi: { color: colors.primary, fontSize: rf(13), fontWeight: "700" },
  suruyorDurdurYazi: { color: "#fff", fontWeight: "800", fontSize: typography.body },
  // UX-101: bağlantı yokken başlatma düğmelerinin nedeni.
  eslesmeSatiri: { minHeight: touch.min, justifyContent: "center" },
  onceBaglanin: { color: colors.warning, fontSize: typography.small, fontWeight: "700", marginBottom: spacing.sm },
  // INC-A-14 + SHP-14 c: satır SARAR — telefonda (360 px) iki hücre yan yana sığmaz, her düğme tam genişlikte tek satır; genişte yan yana.
  manualBtnRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  manualBtnHucre: { flexGrow: 1, flexBasis: 200 },
  startBtnText: { color: "#fff", fontWeight: "800", fontSize: typography.body, textAlign: "center", alignSelf: "stretch" },




  emergencyBtn: {
    backgroundColor: "#7f1d1d",
    borderRadius: 14,
    padding: spacing.lg,
    alignItems: "center",
    marginTop: spacing.md,
    borderWidth: 2,
    borderColor: "#ef4444",
  },
  emergencyBtnText: { color: "#fff", fontWeight: "800", fontSize: typography.body, letterSpacing: 0.3, textAlign: "center", alignSelf: "stretch" },
  // Seans bağlamı DIŞINDA donanım çalışıyor uyarısı (bkz. hardwareRunningOutOfSession).
  hwWarnBanner: {
    backgroundColor: "#7f1d1d",
    borderColor: "#ef4444",
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  hwWarnText: { color: "#fecaca", fontWeight: "700", fontSize: typography.small, textAlign: "center" },
});
