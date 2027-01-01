// Author: mertaygn, cglrgrkn
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, TouchableOpacity } from "react-native";
import { Activity, NotebookPen } from "lucide-react-native";
import { CoilTable } from "@/components/domain/CoilTable";
import { HomeHero } from "@/components/domain/HomeHero";
import { InterruptedSessionNotice } from "@/components/domain/InterruptedSessionNotice";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { ObservationNotesModal, type ObsSession } from "@/components/domain/ObservationNotesModal";
import { useGozlemNotuGosterilebilir, useObsNoteEdge } from "@/hooks/useObsNoteEdge";
import { CabinSensorCard } from "@/components/domain/CabinSensorCard";
import { bobinKartiVerisi } from "@/utils/cabinSensor";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { List } from "@/components/ui/ListRow";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { StopLabel } from "@/components/ui/StopLabel";
import { ValueRow } from "@/components/ui/ValueRow";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { SystemInfoPanel } from "@/components/domain/SystemInfoPanel";
import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";
import { SIDE_BY_SIDE_MIN, type Design } from "@/theme/design";
import { colors, radius, YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";
import { homeStopStyles } from "@/screens/homeStopStyles";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendPlace";
import { useSessionAdoption } from "@/hooks/useSessionAdoption";
import { useShownSessionTime } from "@/hooks/useShownSessionTime";
import { useSessionControl } from "@/hooks/useSessionControl";
import { useStopPress } from "@/hooks/useStopPress";
import { gorunurBobinler } from "@/services/coilVisibility";
import { canliYogunluk, YOGUNLUK_ETIKETI } from "@/utils/intensityView";
import { frekansDegeri } from "@/utils/frequencyText";
import { modEtiketi } from "@/utils/sessionValueTag";
import { KendiDurdurmaIsareti } from "@/components/ui/OwnStopControl";
import { useMiddleStopNeeded } from "@/components/ui/MenuStopBar";
import { PinnedStop, useStopPinned } from "@/components/ui/PinnedStop";
import { donanimRozetDurumu } from "@/components/domain/StmCompatBand";
import { useTranslation } from "react-i18next";
import { kritikMetin, useKritikDil } from "@/i18n/critical";
import { useUserMode } from "@/context/UserModeContext";
import { etkinBicimYereli } from "@/i18n/lang";
import { useAppNav } from "@/context/AppNavContext";
import { useOpenNewRecord } from "@/hooks/useOpenNewRecord";
import type { GecmisSekmesi } from "@/config/access";
import { useResponsive } from "@/hooks/useResponsive";
import { screenJustChanged } from "@/hooks/useTapGuard";
import { kontrolHafizasinaYaz } from "@/utils/controlMemory";
import { cabinContent } from "@/utils/cabinContent";
import { useHeldSpace } from "@/hooks/useHeldSpace";
import { liveSessionPatient, sessionCardValues } from "@/utils/liveSession";
import { cihazOzeti, cihazYok, gorunenListe, ilkKurulumMu, splitSummary } from "@/utils/homeView";
import { speciesLabel } from "@/utils/species";
import { useStopProofWait, useYerelTeyitsiz } from "@/services/estopReasons";
import { sessionUnverified, stoppedByLatch } from "@/utils/sessionFreshness";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";
import { isOpenError } from "@/utils/openError";
import { useOperatorOptional } from "@/context/OperatorContext";
import { effectiveScope, inScope, kimlikIstemi, kimlikIstemiMetni } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta } from "@/utils/patientIdentity";
import { kapsamda } from "@/utils/lastResult";
import {
  ANA_LISTE_SAYFASI,
  KarsilamaKarti,
  SON_ANALIZ_SAYISI,
  SON_DENEY_SAYISI,
  SON_HASTA_SAYISI,
  SonAnalizlerKarti,
  SonDeneylerKarti,
  SonHastalarKarti,
  useAnaEkranListesi,
  type AnaAnaliz,
  type AnaHasta,
  type AnaSeans,
} from "@/components/domain/HomeCards";

/** INC-A-53 (1): Wi-Fi göç / parola uyarısının kat dışı yoklaması — ağ geçidi paneliyle (GatewayStatusPanel) AYNI periyot. */
const GOC_UYARISI_TAZELEME_MS = 8000;
/** Seans sürerken sağdaki kısa liste (tasarım s. 12). */
const PATIENTS_WHILE_RUNNING = 4;

export function DashboardScreen() {
  const { t } = useTranslation();
  const design = useDesign();
  const styles = useDesignStyles(createStyles);
  useKritikDil(); // ACİL DURDUR yazıları (kritikMetin) dil değişince yeniden çizilir
  const { snapshot, wsConnected, gercekWsConnected, eslesmemis, sonVeriZamani, telemetryStale, donanimBelirsiz, haveRealData, tanitimAcik } = useLiveData();
  // UX-101: bağlantı yokken eski değerler "gerçek" gibi sunulmaz — soluk + "son bilinen HH:MM"; "Sistem Hazır" yerine "Cihaza bağlı
  // değil". Bağlantı / zaman her çizimde bağlamdan okunur (geç gelen veri: bağlantı gelince gösterge kalkar). Kırmızı bant kabukta KALIR.
  const baglantiYok = !wsConnected;
  const sonBilinen = sonVeriZamani
    ? t("ana.sonBilinen", { saat: new Date(sonVeriZamani).toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit" }) })
    : t("ana.degerlerDogrulanamadi");
  // SHP-6: eşleşmesi kaldırılmış / eşleştirilmemiş telefon, soketi de kapalıyken "ÇEVRİMDIŞI" değil EŞLEŞTİRİLMEMİŞ der (kırmızı) —
  // cihaz ağda; eksik olan eşleşme. Açık ve geçerli soket varken (başka cihazın 401'i) CANLI doğrudur.
  // DA-37: cihaz satırı (rozet + özet) GERÇEK bağlantıyı söyler — tanıtımda örnek kart "CANLI" göstermez.
  const cihazBagli = gercekWsConnected ?? wsConnected;
  const eslesmemisGoster = eslesmemis === true && !cihazBagli;
  const { userMode, isExpert, isResearcher } = useUserMode();
  const arastirmaProfili = userMode === "researcher"; // UX-042: araştırmanın Ana Ekranı deney · örnek · analiz
  const {
    emergencyStop, isActive: seansAktif, treatment, elapsedSec, remainingSec, stopSession, sessionStopping, stopping, loading, benimse,
    durdurmaTeyitsiz, dbSessionId, seansNesli,
  } = useSessionControl();
  // UX-098: kendi düğmesi sayfanın çok altında olabilir (1 034 px) → işaret yalnız düğme görünür alandayken sayılır; yuvadayken hep görünür (C15).
  const acilDurdurRef = useRef<View>(null);
  const stopAllPress = useStopPress(emergencyStop, true, acilDurdurRef, true);
  const stopPinned = useStopPinned();
  // UX-098 (G5b, Y562 karar 6) + UX-010: seans sürerken Ana Ekran'ın EN ÜSTÜNDE Kontrol'deki seans kartının AYNISI (geçen / kalan, çubuk,
  // Durdur + ACİL DURDUR) — aynı kanca, aynı sayaç: Ana Ekran "KALAN 30 dk" derken Kontrol 29:13 demez. Davranış aynen, yalnız yer.
  const kartAcilDurdurRef = useRef<View>(null);
  // Y212 · S-D67.11 (Kontrol ile AYNI kural): açılıştan SONRA başka istemcide / AI Pro'da başlatılan seans (WS'te YOK → VAR geçişi) benimsenir
  // — geç gelen veri: kart, seans sonradan gelince de çizilir. Açılıştaki seans kancanın `/session/active` okumasından gelir.
  const wsSeans = snapshot.activeTreatment?.isActive === true ? snapshot.activeTreatment : null;
  const seansHastasi = liveSessionPatient(snapshot);
  useSessionAdoption({
    wsSeans, hastaAdi: seansHastasi.name, isActive: seansAktif, seansNesli, mesgul: loading || stopping, benimse,
  });
  // Kart TEK değere bağlı: kanca seansı açarken değerleri de aynı anda kurar (`isActive` ⇒ `treatment`); UX-010 gizlemeleri de buna bakar.
  const kancaSeansi = seansAktif && treatment ? treatment : null;
  // INC-A-31 (R4a5-VG-1): kanca YEREL durumla sürer (eşleşmesi kaldırılan telefonda /session/active 401 → `if (!sess) return`, sayaç
  // sürer). SHP-6: eşleşmemiş + soket kapalı telefon seansı canlı gibi GÖSTERMEZ (canlı durum boşaltıldı) → kart çizilmez; soket yalnız
  // KOPUKSA kart BAYAT ("VERİ DOĞRULANMADI", nabız yok — UX-101). Karar her çizimde canlı bağlantıdan (geç gelen veri).
  const seansKarti = kancaSeansi && !eslesmemisGoster ? kancaSeansi : null;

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
  /** 2.4.5 #19: son dakikada kalan süre saniyeyle ("0 dk" yazmaz); daha uzunsa ya da toplam bilinmiyorsa null. */
  const secondsLeft = at.durationSec > 0 ? Math.max(0, Math.floor(at.durationSec - at.elapsedSec)) : null;
  const lastSeconds = secondsLeft !== null && secondsLeft < 60 ? secondsLeft : null;
  const activeHz = frekansDegeri(at.frequencyHz || 0, coils.filter((c) => c.running).map((c) => c.frequencyHz));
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

  // UX-008 + UX-007 (B2): bağlantı bilgisi TEK satırda (rozet + özet); rozetler, ölçüler, bobinler ve paneller "Ayrıntı ▸" altında KATLI.
  // Donanım ÇALIŞIRKEN ayrıntı varsayılan AÇIK (hangi bobin enerjili görünür; kullanıcı kapatabilir) — karar her çizimde canlı veriden
  // (geç gelen veri: bobin sonradan çalışmaya başlayınca ayrıntı kendiliğinden açılır).
  // DOG-5 (INC-A-39 (3)): seçim VERİLDİĞİ durumla saklanır — boşta verilen "kapat" bobin sonradan enerjilenince geçerli DEĞİL (varsayılan döner).
  const [ayrintiSecimi, setAyrintiSecimi] = useState<{ acik: boolean; calisirken: boolean } | null>(null);
  const ayrintiAcik = ayrintiSecimi && ayrintiSecimi.calisirken === hardwareRunning ? ayrintiSecimi.acik : hardwareRunning;
  // GY-3 (INC-A-39 (3)): okunmamış HATA bildirimi (ör. teyitsiz STOP) katlı listede kalmaz, özet yeşil kalmaz.
  const hataBildirimi = (snapshot.notifications ?? []).some(isOpenError);
  // X-1 (INC-A-40): SHP-4 Wi-Fi göç / parola uyarısı ağ geçidi panelinde KATLI kalmaz. GEÇ GELEN VERİ: açılışta + bağlantı her
  // değiştiğinde yeniden okunur (panelin kendisi E'nin — yalnız yeri değişir).
  // INC-A-53 (1) (PLT-2 / GG-1): masaüstünde WS kopmaz, hotspot birkaç saniye SONRA açılıp parola bekler → kat KAPALIYKEN durum panelle
  // AYNI periyotla yeniden okunur (kalkan uyarı da kat dışından çekilir); kat açıkken panelin kendi yoklaması yeter, kapanınca hemen okunur.
  const [gocUyarisi, setGocUyarisi] = useState(false);
  useEffect(() => {
    if (ayrintiAcik) return undefined;
    let iptal = false;
    const oku = () => {
      // INC-A-63 (PLT-8): sunucu bu alanları yalnız CİHAZIN KENDİ ekranına doldurur → telefonda / tünelde okunmaz (adres her turda bakılır:
      // keşif sonradan değiştirebilir). (DG-12) Okunamayan yanıt (null) "uyarı yok" DEĞİL — son iyi değer kalır (panelin kendi kuralı).
      if (!backendBuMakinede()) {
        setGocUyarisi(false);
        return;
      }
      void apiGet<{ hotspotParolaBekliyor?: boolean; hotspotYabanciSsid?: string | null; hotspotPemfAcmiyor?: boolean } | null>(
        "/gateway/status", null, { silent: true },
      ).then((d) => {
        if (!iptal && d) setGocUyarisi(Boolean(d.hotspotParolaBekliyor || d.hotspotYabanciSsid || d.hotspotPemfAcmiyor));
      });
    };
    oku();
    const zamanlayici = setInterval(oku, GOC_UYARISI_TAZELEME_MS);
    return () => {
      iptal = true;
      clearInterval(zamanlayici);
    };
  }, [wsConnected, ayrintiAcik]);
  const estopTeyitsiz = snapshot.estopTeyit?.teyitli === false && snapshot.estopTeyit?.calisiyordu !== false;
  const cihazDurumu = { wsConnected: cihazBagli, donanim: donanimRozetDurumu(snapshot), kart: snapshot.stm, veriGeldi: haveRealData };
  // BG80 · TG 9: kart takılı değilken yeşil "CANLI" ve öne çıkan "Yeni seans" yok (karar her çizimde canlı durumdan — kart takılınca döner).
  const kartYok = cihazYok(cihazDurumu);
  const ozetHam = cihazOzeti(t, {
    ...cihazDurumu,
    eslesmemis: eslesmemis === true,
    bagli: connectedCount,
    toplam: coilTotal,
    calisiyor: hardwareRunning,
    // INC-A-56 (3) (R4a16-MET-3): teyitsiz ACİL DURDUR (Y227: bobin çalışıyorduysa) / mandal — "Cihaz hazır" DENMEZ (metinler yalnız okunur).
    estopUyari: estopTeyitsiz
      ? kritikMetin("guvenlik.acilDurdur.teyitsizBaslik")
      : snapshot.estopMandali?.aktif === true
        ? t("ana.cihaz.kilitli") // bant başlığını ("ACİL DURDUR KİLİTLİ …") YİNELEMEZ — durum + eylem
        : null,
  });
  // Okunmamış hata varken satır kırmızıdır; "⚠ Cihaz hazır" çelişkiydi → hazır yerine uyarının olduğunu söyler (uyarı katın dışında yazar).
  const ozet = !hataBildirimi ? ozetHam
    : { ton: "tehlike" as const, metin: ozetHam.ton === "iyi" ? t("ana.cihaz.uyariVar", { bagli: connectedCount, toplam: coilTotal }) : ozetHam.metin };
  // UX-003 / 042 / 111: iş kartları yalnız BOŞTA — seans (kancada sürse de) / enerjili bobin varken ekranın işi izlemek ve durdurmak.
  // INC-A-41 eki (Y675 · R4a-10 GUV-1): STM belirsizken (A-59: belirsiz = ÇALIŞIYOR sayılır) boşta DEĞİL — uygulama boyu kilit, GES'le aynı kaynak.
  // INC-A-56 (3) MET-3: teyitsiz ACİL DURDUR'da da boşta DEĞİL (bobinler çalışıyor OLABİLİR — backend teyitten bağımsız running:false yayınlar).
  const bosta = !kancaSeansi && !hardwareRunning && donanimBelirsiz !== true && !estopTeyitsiz;
  const { navigateTo, selectedPatient, setSelectedPatient, kontrolHafizasi, gecmisSekmesiIste } = useAppNav();
  const yeniKayitAc = useOpenNewRecord();
  // INC-A-40 X-2: "Tümü" Geçmiş'in DOĞRU sekmesini açar (analizler → yapay zekâ / Analizler; deneyler → Seanslar).
  const gecmiseGit = (sekme: GecmisSekmesi) => {
    gecmisSekmesiIste?.(sekme);
    navigateTo("gecmis");
  };
  // INC-A-28 (DG-1): Ana Ekran'daki seans kartından durdurulan seansın da gözlem notu sorulur — Kontrol'le AYNI kural (UX-001: teyitsiz
  // durdurmada ve ACİL DURDUR mandalı kuruluyken açılmaz; enerjili bobin varken görünmez).
  // INC-A-40 (VG-1): not YALNIZ bu kartın Durdur'unda sorulur (benimsenen seansta oradaki hekimin notu ezilmez); ad SEANSIN hastasından
  // (canlı durum) — son seçilen hasta başka hayvan olabilir.
  // INC-A-49 (UX-001 +087, Y691): Kontrol'deki gibi pencere KENDİLİĞİNDEN açılmaz — kartın yerinde isteğe bağlı tek satır; satıra
  // dokununca O seansın penceresi açılır. Kimlik karşılaştırması: `gozlem` her seansta yeni nesne → eski "açık" bilgisi taşınmaz.
  const [acikNot, setAcikNot] = useState<ObsSession | null>(null);
  const noteSpace = useHeldSpace(seansAktif); // ✕ ile kapatılan not satırının yeri: altındaki düğmeler yerinden oynamaz
  const { gozlem, kapat: gozlemKapat, kendiDurdurmaBasildi, kendiDurdurmaGeriAl } = useObsNoteEdge({
    isActive: seansAktif,
    treatment,
    patientName: seansHastasi.name,
    dbSessionId: dbSessionId ?? null,
    seansNesli,
    durduruluyor: sessionStopping,
    bagli: !baglantiYok,
    durdurmaTeyitsiz,
    mandalAktif: snapshot.estopMandali?.aktif === true,
    acikNot,
  });
  const kartDurdur = () => {
    const basis = kendiDurdurmaBasildi();
    const sonuc = stopSession();
    // INC-A-53 (2b): durdurma başarısızsa (false — ağ / 5xx, seans sürer) BU basışın "kendi durdurdum" işareti geri alınır.
    void Promise.resolve(sonuc).then((ok) => {
      if (ok === false) kendiDurdurmaGeriAl(basis);
    });
    return sonuc;
  };
  // INC-A-39 (1): pencere (RN Modal, içinde ACİL DURDUR yok) kayan ACİL DURDUR görünürken AÇILMAZ — kural Kontrol'le tek kaynak.
  const gozlemGosterilebilir = useGozlemNotuGosterilebilir(snapshot);
  const { contentWidth } = useResponsive();
  // Geç gelen veri: listeler bağlantı gelince ve seans / sürüş bitince yeniden okunur (S-242.5).
  const tazele = `${wsConnected}|${hardwareRunning}`;
  // INC-A-38 + DOG-3: sayfalı istek (limitsiz /patients tüm tabloyu deşifre eder); kapsam aşağıda istemcide süzülür.
  const hamHastalar = useAnaEkranListesi<AnaHasta>(
    arastirmaProfili ? null : `/patients?limit=${ANA_LISTE_SAYFASI}`, true, ANA_LISTE_SAYFASI, tazele,
  );
  const hamDeneyler = useAnaEkranListesi<AnaSeans>(
    arastirmaProfili ? `/history/?limit=${ANA_LISTE_SAYFASI}` : null, false, ANA_LISTE_SAYFASI, tazele,
  );
  // Karşılamanın ilk adımı ("Örneği kaydedin"): deney yokken örnek olabilir.
  const hamOrnekler = useAnaEkranListesi<AnaHasta>(
    arastirmaProfili && ilkKurulumMu(hamDeneyler) ? `/patients?limit=${ANA_LISTE_SAYFASI}` : null, true, ANA_LISTE_SAYFASI, tazele,
  );
  const hamAnalizler = useAnaEkranListesi<AnaAnaliz>(
    arastirmaProfili ? `/ai/log?limit=${ANA_LISTE_SAYFASI}` : null, true, ANA_LISTE_SAYFASI, tazele,
  );
  // ⚠️ INC-A-38 (Y666 · D2.70 / Y103 / D2.68 / O-A3.6): uçlar operatör süzgeci UYGULAMAZ (yalnız profil) → kapsam istemcide ZORUNLU.
  // Kural hedef ekranlarla (Hastalar / Geçmiş / AI Geçmişi) AYNI: kimlik `operatorEmail` (sağlayıcı yoksa "" — fail-closed), kapsam
  // onların varsayılanı "Benim" (kendi + sahipsiz; kayıtlı operatörlü cihazda ev sahibi kuralı `effectiveScope`'ta). Kimliksizken (kilit,
  // operatör seçilmedi) kartlar hasta / örnek adı GÖSTERMEZ, kimlik ister — '▶ Seans' satırı da yok: PatientGate'in kimlik kapısı
  // atlanamaz. Karar her çizimde (geç gelen veri: kimlik sonradan gelir / kilitle düşer).
  const op = useOperatorOptional();
  const myEmail = (op?.operatorEmail || "").toLowerCase();
  const kimlikVar = myEmail !== "";
  const kapsam = effectiveScope("mine", { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  const kartKimlikIstemi = kimlikIstemi(kimlikIstemiMetni(), op?.kimlikDbOkunamiyor);
  const hastalar = gorunenListe(hamHastalar, kimlikVar, (h) => inScope(h, kapsam, myEmail), SON_HASTA_SAYISI);
  const deneyler = gorunenListe(hamDeneyler, kimlikVar, (s) => inScope(s, kapsam, myEmail), SON_DENEY_SAYISI);
  const ornekler = gorunenListe(hamOrnekler, kimlikVar, (h) => inScope(h, kapsam, myEmail), 1);
  const analizler = gorunenListe(hamAnalizler, kimlikVar, (a) => kapsamda(a, kapsam, myEmail), SON_ANALIZ_SAYISI);
  // Kartlar seansı BAŞLATMAZ: Kontrol'ü açar (sürüşten önce değerleri gösteren onay orada); seçilen hasta Kontrol'e taşınır.
  const seansAc = (h?: AnaHasta) => {
    if (screenJustChanged()) return; // Bildirimler ✕'ine çift basışın ikincisi alttaki hastayı seçmesin
    if (h) setSelectedPatient(secilenHasta(h));
    navigateTo("control");
  };
  const deneyAc = () => {
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "aipro");
    navigateTo("control");
  };

  // Tasarım s. 12: bilinen, doğrulanmış seans sürerken sağda sıradaki hastalar da durur. Seans dışı enerjili bobinde, teyitsiz durdurmada,
  // bağlantı ya da kart belirsizken DURMAZ — o anda ekranın tek işi izlemek ve durdurmaktır.
  const seansBayat = telemetryStale || !wsConnected || sessionUnverified(snapshot, haveRealData);
  const yerelTeyitsiz = useYerelTeyitsiz();
  const stopProof = useStopProofWait(snapshot);
  const coilsStopped = stoppedByLatch({ snapshot, wsConnected, telemetryStale, haveRealData }, yerelTeyitsiz);
  // Üst çubuktaki ve Seans ekranındaki süreyle aynı; doğrulanamıyorken son doğrulanan değerde durur (BG79).
  const awaitingFirstData = wsConnected && !sessionUnverified(snapshot, haveRealData);
  const time = useShownSessionTime({ active: seansAktif, stale: seansBayat, awaitingFirstData, elapsedSec, remainingSec, sessionId: dbSessionId });
  // Y832: bilgisayarda seans kartı ve sol menünün altındaki çubuk yeter; durum kuşkuluysa şerit kalır.
  const middleStop = useMiddleStopNeeded(!!seansKarti && !time.frozen && donanimBelirsiz !== true && !estopTeyitsiz && !yerelTeyitsiz);
  const seansIzleniyor = !!seansKarti && !!wsSeans && !seansBayat && donanimBelirsiz !== true && !estopTeyitsiz;
  const ozetParcalari = eslesmemisGoster
    ? { title: t("ana.rozetEslesmemis"), detail: ozet.metin }
    : cihazBagli
      ? splitSummary(ozet.metin)
      : { title: ozet.metin, detail: t("ana.cihaz.bobinBilinmiyor") };
  // Telefonda özet tek satırdır (tasarım s. 141); iki ayrı cümleden kurulan durumlar orada da iki satır kalır.
  const ozetTekSatir = design.phone && !eslesmemisGoster && cihazBagli;
  const bagliBobinler = cihazBagli && !kartYok ? coils.filter((c) => c.connected).map((c) => c.id) : [];
  const calisanBobinler = coils.filter((c) => c.running).map((c) => c.id);
  const kayitYok = arastirmaProfili ? ilkKurulumMu(hamDeneyler) : ilkKurulumMu(hamHastalar);

  const sonHastalarKarti = (enCok: number) => (
    <SonHastalarKarti
      durum={hastalar.tur === "tamam" ? { ...hastalar, liste: hastalar.liste.slice(0, enCok) } : hastalar}
      kimlikIstemi={kartKimlikIstemi}
      onSeans={seansAc}
      onTumu={() => navigateTo("patients")}
      onEkle={yeniKayitAc}
    />
  );
  const sonDeneylerKarti = <SonDeneylerKarti durum={deneyler} kimlikIstemi={kartKimlikIstemi} onTumu={() => gecmiseGit("seanslar")} />;
  const isKartlari = arastirmaProfili ? (
    <>
      {kayitYok ? <KarsilamaKarti arastirma kayitVar={ornekler.tur === "tamam" && ornekler.liste.length > 0} onEkle={yeniKayitAc} onBaslat={deneyAc} /> : sonDeneylerKarti}
      <SonAnalizlerKarti durum={analizler} kimlikIstemi={kartKimlikIstemi} onTumu={() => gecmiseGit("yapayZeka")} />
    </>
  ) : kayitYok ? (
    <KarsilamaKarti arastirma={false} onEkle={yeniKayitAc} onBaslat={() => seansAc()} />
  ) : (
    sonHastalarKarti(SON_HASTA_SAYISI)
  );
  // Sağ sütun: boşta kişinin işi; ayrıntı açıkken sistem bilgileri (tasarım s. 9, 11).
  const yanSutun = (
    <>
      {bosta && !ayrintiAcik ? isKartlari : null}
      {seansIzleniyor ? (arastirmaProfili ? sonDeneylerKarti : sonHastalarKarti(PATIENTS_WHILE_RUNNING)) : null}
      {ayrintiAcik ? (
        <>
          <SystemInfoPanel />
          <GatewayStatusPanel />
        </>
      ) : null}
    </>
  );
  const cihazPaneli = (
    <HomeHero
      summary={{ tone: ozet.ton, ...(ozetTekSatir ? { title: withoutLeadingSymbol(ozet.metin), detail: "" } : ozetParcalari) }}
      offline={!cihazBagli || kartYok}
      research={arastirmaProfili}
      start={bosta ? {
        hint: arastirmaProfili ? t("ana.yeniDeney.aciklama") : t("ana.kontrolPanelinden"),
        explanation: !cihazBagli ? (arastirmaProfili ? t("kontrol.ekran.onceBaglaninArastirma") : t("kontrol.ekran.onceBaglanin")) : arastirmaProfili ? t("ana.yeniDeney.aciklama") : t("ana.yeniSeans.aciklama"),
        onPress: arastirmaProfili ? deneyAc : () => seansAc(),
      } : undefined}
      detailsOpen={ayrintiAcik}
      onToggleDetails={() => setAyrintiSecimi({ acik: !ayrintiAcik, calisirken: hardwareRunning })}
      connected={bagliBobinler}
      running={calisanBobinler}
      // Kabin yalnız bağlı ve kayıtlı hayvan / örnek varken doludur (tasarım s. 163, 164).
      content={!cihazBagli || kartYok || kayitYok ? undefined : cabinContent(arastirmaProfili, selectedPatient?.species)}
    />
  );
  const ayrinti = ayrintiAcik ? (
    <View style={styles.stack} testID="ana-ayrinti-icerik">
      <CoilTable coils={coils.map(bobinKartiVerisi)} dimmed={baglantiYok} stopUnconfirmed={estopTeyitsiz || yerelTeyitsiz || stopProof === "overdue"} stopPending={stopProof === "pending"} note={baglantiYok ? <Text style={styles.sonBilinen}>{sonBilinen}</Text> : null} />
      {/* Y306 (madde 6): MLX alanı bobin satırında değil — AYRI kabin sensörü satırı. */}
      <CabinSensorCard />
      {/* [S4 adım 3] kompakt liste kaydırılmıyor; tam listeye üst çubuktaki zilden ulaşılır. Bildirim yoksa boş kutu çizilmez. */}
      {(snapshot.notifications ?? []).length > 0 ? <NotificationCenter maxVisible={4} compact /> : null}
    </View>
  ) : null;

  return (
    <Page testID="ana-ekran">
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
      {/* UX-098 / UX-010: seans sürerken EN ÜSTTE seans kartı (hasta · geçen / kalan · [Durdur] [ACİL DURDUR]). Kartın ACİL DURDUR'u kendi
          işaretini taşır (görünür alandayken kayan çubuk gizlenir — Kontrol'deki UX-023 yöntemi). Aşağıdaki yapışkan ACİL DURDUR yalnız bilgisayarda, kart ve menü çubuğu yeterken kalkar (Y832). */}
      {seansKarti ? (
        <View testID="ana-seans-karti">
          <SessionProgressCard
            isActive
            subject={seansHastasi.name ? (
              <Text style={styles.seansHasta} numberOfLines={2} testID="ana-seans-hasta">
                <Text style={styles.seansHastaAdi}>{seansHastasi.name}</Text>
                {[speciesLabel(t, seansHastasi.species), sahipYazisi(t, seansHastasi.owner, userMode)].filter(Boolean).map((x) => ` · ${x}`).join("")}
              </Text>
            ) : null}
            // Telefonda kart kısa kalır, kabin Seans ekranında çizilir (tasarım s. 146).
            cabin={contentWidth >= SIDE_BY_SIDE_MIN ? {
              connected: coils.filter((c) => c.connected).map((c) => c.id),
              running: calisanBobinler,
              content: cabinContent(arastirmaProfili, snapshot.patient?.species, seansKarti.mode),
            } : undefined}
            mode={seansKarti.mode}
            elapsedSec={time.elapsedSec}
            remainingSec={time.remainingSec}
            paused={time.paused}
            // INC-A-31 (VG-2, D1.70): seans ortasında süre değişince toplam mutabakattan (geçen + kalan); süresizde kaydın değeri.
            durationSec={seansKarti.durationSec > 0 ? time.elapsedSec + time.remainingSec : seansKarti.durationSec}
            {...sessionCardValues(wsSeans, seansKarti)}
            intensityMt={seansKarti.intensityMt}
            // INC-A-31 (VG-2): CANLI ölçüm önce — benimseme anındaki kopya seans boyunca donmasın. INC-A-39 (2): canlı durum VARKEN yalnız onun
            // değeri — ölçüm DÜŞÜNCE (sensör sustu, D1.76 → null) "—"; `??` benimseme kopyasına düşüp eski mT'yi ölçülmüş gibi gösteriyordu (D1.89).
            measuredIntensityMt={wsSeans ? wsSeans.measuredIntensityMt ?? null : seansKarti.measuredIntensityMt ?? null}
            measuredPeakMt={wsSeans ? wsSeans.measuredPeakMt ?? null : seansKarti.measuredPeakMt ?? null}
            dutyTemsilYuzde={wsSeans ? wsSeans.dutyTemsilYuzde ?? null : null}
            odakDozMt={wsSeans ? wsSeans.odakDozMt ?? null : null}
            odakBobinSayisi={wsSeans ? wsSeans.odakBobinSayisi ?? null : null}
            bobinFrekanslari={coils.filter((c) => c.running).map((c) => c.frequencyHz)}
            onStop={kartDurdur}
            onEmergencyStop={emergencyStop}
            loading={sessionStopping}
            stopping={stopping}
            stale={seansBayat}
            stopped={coilsStopped}
            awaitingFirstData={awaitingFirstData && !time.frozen}
            acilDurdurRef={kartAcilDurdurRef}
          />
          <KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />
        </View>
      ) : null}
      {/* INC-A-49 (UX-001 +087): gözlem notu satırı seans kartının YERİNDE — güvenlik koşulları penceresiyle AYNI (`useObsNoteEdge`:
          teyitsiz durdurmada / mandalda not yok · `useGozlemNotuGosterilebilir`: enerjili bobinde, canlı seansta, STM belirsizken YOK). */}
      {gozlem !== null && acikNot !== gozlem && gozlemGosterilebilir ? (
        <View style={styles.gozlemSatiri} onLayout={noteSpace.measure} testID="ana-gozlem-satiri">
          <View style={styles.gozlemSatirAc}>
            <Button
              variant="ghost"
              icon={<NotebookPen />}
              label={arastirmaProfili ? t("hasta.gozlem.satirAcNumune") : t("hasta.gozlem.satirAc")}
              accessibilityLabel={arastirmaProfili ? t("hasta.gozlem.satirAcNumune") : t("hasta.gozlem.satirAc")}
              onPress={() => setAcikNot(gozlem)}
              testID="ana-gozlem-satiri-ac"
            />
          </View>
          <CloseButton onPress={() => { noteSpace.hold(); gozlemKapat(); }} label={t("hasta.gozlem.satirAtla")} testID="ana-gozlem-satiri-atla" />
        </View>
      ) : noteSpace.space}
      {/* BG79 · Y777: elektrik kesintisinde yarıda kalan seansın tek satırı (Seans ekranıyla aynı bileşen; kimliksizken adsız). */}
      <InterruptedSessionNotice idle={!seansAktif && !hardwareRunning && !tanitimAcik} connected={wsConnected} profile={userMode} showName={kimlikVar} />
      {/* GY-3 + X-1: kat KAPALIYKEN okunmamış hata bildirimi ve Wi-Fi göç / parola uyarısı katın dışında (açıkken içerde, tek kez). */}
      {!ayrintiAcik && (hataBildirimi || gocUyarisi) ? (
        <View style={styles.stack} testID="ana-kat-disi">
          {hataBildirimi ? <NotificationCenter maxVisible={4} compact /> : null}
          {gocUyarisi ? <GatewayStatusPanel /> : null}
        </View>
      ) : null}

      {/* Seans kartı YOKKEN enerjili donanım (AI Pro / başka istemci / fiziksel — seans bağlamı dışı) ya da henüz benimsenmemiş seans:
          durum kartı. UX-010: seans kartı üstteyken çizilmez. SHP-12 b: boş hasta alanı tek başına "·" / "Sahip:" bırakmaz. */}
      {!seansKarti && hardwareRunning ? (
        <Panel title={at.isActive ? (modEtiketi(t, at.mode) || t("ana.aktifSeans")) : t("ana.donanimCalisiyor")} icon={<Activity />} testID="ana-durum-karti">
          <View style={styles.durumMetin}>
            {seansHastasi.name ? (
              <Text style={styles.durumHasta} testID="ana-durum-hasta">
                {[seansHastasi.name, speciesLabel(t, seansHastasi.species), snapshot.patient?.name === seansHastasi.name && snapshot.patient.breed].filter(Boolean).join(" · ")}
              </Text>
            ) : (
              // Enerjili donanım hasta bağlamı DIŞINDA (AI Pro / başka istemci / fiziksel) — eski "Hasta Özeti" kartının bilgisi burada sürer.
              <Text style={styles.durumHasta} testID="ana-durum-hasta">{t("ana.aktifHastaYok")}</Text>
            )}
            {seansHastasi.name && seansHastasi.owner ? (
              // INC-A-37: araştırmada `owner` örneğin GRUBU (E:G5-H UX-040) → "Grup: …"; klinikte "Sahip: …" AYNEN.
              <Text style={styles.durumAlt}>
                {arastirmaProfili ? t("hasta.kart.grup", { grup: seansHastasi.owner }) : `${t("hasta.kart.sahip")}${seansHastasi.owner}`}
              </Text>
            ) : null}
            <Text style={styles.durumAlt}>
              {at.isActive
                ? t("ana.calisanBobinKalan", { count: runningCount, kalan: lastSeconds === null ? at.remainingMin : "< 1" })
                : t("ana.calisanBobinDisi", { count: runningCount })}
            </Text>
          </View>
          {/* UX-101: bağlantı yokken ölçümler soluk + son bilinen zaman. Seans kartı varken aynı sayılar kartta yazar (UX-010, tasarım s. 12). */}
          {baglantiYok && <Text style={styles.sonBilinenSatir}>{sonBilinen}</Text>}
          <View style={baglantiYok && styles.soluk} testID="ana-olcumler">
            <List>
              {/* 2.4.5 #16: seansın frekansı bilinmiyorsa çalışan bobinlerinki; o da yoksa "0 Hz" yerine satır yok. */}
              {activeHz === "0" ? null : <ValueRow label={t("ana.aktifFrekans")} value={t("kontrol.sablon.deger.frekansDegeri", { hz: activeHz })} />}
              {/* D1.89 · B-6.27: etiket HANGİ sayının gösterildiğini söyler (ölçülen / kayıt / AI Pro duty); yoksa "—". */}
              <ValueRow label={YOGUNLUK_ETIKETI[yogunluk.tur]} value={yogunluk.deger} />
              {/* Seans kartı YOKKEN sürdüğü görülen (henüz benimsenmemiş) seansın kalan süresi. */}
              {at.isActive ? <ValueRow label={t("ana.kalanSure")} value={lastSeconds === null ? t("ana.dakika", { dk: at.remainingMin || 0 }) : t("seans.detay.sureSn", { s: lastSeconds })} /> : null}
              <ValueRow label={t("ana.bagliBobin")} value={`${connectedCount} / ${coilTotal}`} />
            </List>
          </View>
        </Panel>
      ) : null}

      {/* GI3 GB-B4 · Y330 deseni: ACİL DURDUR aşağı kaydırırken görünür alanda KALIR (yapışkan, web). Eskiden "Aktif Seans" kartının
          İÇİNDEYDİ: yapışkan stil yoktu, olsa da sticky kartın kutusundan çıkamazdı → bobin ızgarasına inince ekranda durdurma kalmıyordu
          (kayan düğme A-51 ile gizli). Artık ekran kabının DOĞRUDAN çocuğu (yeni düğme YOK; aynı koşul, aynı `emergencyStop`). */}
      {hardwareRunning && middleStop ? (
        <>
          {/* F-1 a11y: ekran-okuyucu için rol+etiket+ipucu (WCAG 4.1.2). Çift-tık koruması BİLEREK YOK —
              acil-durdurma her dokunuşta anında ateşlenmeli (panik çift-dokunuş yutulmamalı). */}
          <PinnedStop>
          <TouchableOpacity
            ref={acilDurdurRef}
            style={[homeStopStyles.button, YAPISKAN_ACIL_DURDUR]}
            {...stopAllPress}
            // TESTID-G8: öğretici (G8) ve ekran taraması hedefleri ADA değil kalıcı kimliğe bağlanır.
            testID="ana-acil-durdur"
            accessibilityRole="button"
            accessibilityLabel={kritikMetin("guvenlik.acilDurdur.erisimEtiketi")}
            accessibilityHint={kritikMetin("guvenlik.acilDurdur.erisimIpucu")}
          >
            <StopLabel textStyle={homeStopStyles.text} text={kritikMetin("guvenlik.acilDurdur.tumBobinlerDugme")} />
          </TouchableOpacity>
          </PinnedStop>
          {/* D1.E02 · A-51: düğme ÇİZİLDİĞİ ve (UX-098) GÖRÜNÜR ALANDA olduğu sürece kayan ACİL DURDUR gizlenir (aynı koşulun içinde). */}
          <KendiDurdurmaIsareti hedef={acilDurdurRef} pinned={stopPinned} />
        </>
      ) : null}

      {/* Tasarım s. 9: solda cihaz ve sıradaki iş, sağda kişinin kayıtları. Ayrıntı açıkken bobin tablosu + sistem bilgileri (s. 11); cihaz
          çalışırken önce hangi bobinin enerjili olduğu okunur, cihaz satırı onun altındadır (s. 12). */}
      <Page side={bosta || seansIzleniyor || ayrintiAcik ? yanSutun : undefined} columnsWhenLow={!ayrintiAcik} testID={bosta ? "ana-is-kartlari" : "ana-izleme"}>
        {hardwareRunning && ayrintiAcik ? null : cihazPaneli}
        {ayrinti}
        {hardwareRunning && ayrintiAcik ? cihazPaneli : null}
      </Page>

      <ObservationNotesModal
        visible={gozlem !== null && acikNot === gozlem && gozlemGosterilebilir}
        session={gozlem}
        onClose={gozlemKapat}
        numune={arastirmaProfili}
      />
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    stack: { gap: d.layout.gap },
    // UX-101: bağlantı yokken eski değerler soluk + son bilinen zaman satırı.
    soluk: { opacity: 0.45 },
    sonBilinen: { color: colors.warn, fontSize: d.type.small, fontWeight: "600", paddingHorizontal: d.layout.pad, paddingTop: d.space.md },
    sonBilinenSatir: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
    // INC-A-49 (UX-001): isteğe bağlı gözlem notu satırı — Seans ekranındakiyle aynı görünüm
    gozlemSatiri: { flexDirection: "row", alignItems: "center", borderRadius: radius.panel, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
    gozlemSatirAc: { flex: 1, alignItems: "flex-start" },
    seansHasta: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body },
    seansHastaAdi: { color: colors.text, fontSize: d.type.row, fontWeight: "700" },
    durumMetin: { gap: 2 },
    durumHasta: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    durumAlt: { color: colors.textSecondary, fontSize: d.type.body },
  });
