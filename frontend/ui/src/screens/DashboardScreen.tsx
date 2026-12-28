// Author: mertaygn, cglrgrkn
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, TouchableOpacity } from "react-native";
import { Clock, RadioTower, Wifi } from "lucide-react-native";
import { CoilCard } from "@/components/domain/CoilCard";
import { InterruptedSessionNotice } from "@/components/domain/InterruptedSessionNotice";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { ObservationNotesModal, type ObsSession } from "@/components/domain/ObservationNotesModal";
import { useGozlemNotuGosterilebilir, useGozlemNotuKenari } from "@/hooks/useGozlemNotuKenari";
import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { bobinKartiVerisi } from "@/utils/kabinSensoru";
import { Card } from "@/components/ui/Card";
import { MetricCard } from "@/components/ui/MetricCard";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { StatusPill } from "@/components/ui/StatusPill";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { SystemInfoPanel } from "@/components/domain/SystemInfoPanel";
import { GatewayStatusPanel } from "@/components/domain/GatewayStatusPanel";
import { colors, spacing, typography, rf, rs, layoutMax, radius, touch, YAPISKAN_ACIL_DURDUR } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import { useSeansBenimseme } from "@/hooks/useSeansBenimseme";
import { useSessionControl } from "@/hooks/useSessionControl";
import { espEtkinMi, gorunurBobinler } from "@/services/bobinGorunurlugu";
import { canliYogunluk, YOGUNLUK_ETIKETI } from "@/utils/yogunlukGosterimi";
import { modEtiketi } from "@/utils/seansDegerEtiketi";
import { KendiDurdurmaIsareti } from "@/components/ui/KendiDurdurmaKontrolu";
import { donanimRozetDurumu } from "@/components/domain/StmUyumBandi";
import { useTranslation } from "react-i18next";
import { kritikMetin, useKritikDil } from "@/i18n/kritik";
import { useUserMode } from "@/context/UserModeContext";
import { etkinBicimYereli } from "@/i18n/dil";
import { useAppNav } from "@/context/AppNavContext";
import { useYeniKayitAc } from "@/hooks/useYeniKayitAc";
import type { GecmisSekmesi } from "@/config/access";
import { useResponsive } from "@/hooks/useResponsive";
import { kontrolHafizasinaYaz } from "@/utils/kontrolHafizasi";
import { cihazOzeti, cihazYok, gorunenListe, ilkKurulumMu } from "@/utils/anaEkran";
import { sessionUnverified } from "@/utils/sessionFreshness";
import { useOperatorOptional } from "@/context/OperatorContext";
import { effectiveScope, inScope, kimlikIstemi, kimlikIstemiMetni } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta } from "@/utils/hastaKimligi";
import { kapsamda } from "@/utils/sonAnaliz";
import {
  ANA_LISTE_SAYFASI,
  KarsilamaKarti,
  SON_ANALIZ_SAYISI,
  SON_DENEY_SAYISI,
  SON_HASTA_SAYISI,
  SonAnalizlerKarti,
  SonDeneylerKarti,
  SonHastalarKarti,
  YeniSeansKarti,
  useAnaEkranListesi,
  type AnaAnaliz,
  type AnaHasta,
  type AnaSeans,
} from "@/components/domain/AnaEkranKartlari";

/** INC-A-53 (1): Wi-Fi göç / parola uyarısının kat dışı yoklaması — ağ geçidi paneliyle (GatewayStatusPanel) AYNI periyot. */
const GOC_UYARISI_TAZELEME_MS = 8000;

export function DashboardScreen() {
  const { t } = useTranslation();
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
  // UX-098: kendi düğmesi telefonda sayfanın çok altında (1 034 px) — işaret yalnız düğme görünür alandayken kayan çubuğu gizler.
  const acilDurdurRef = useRef<View>(null);
  // UX-098 (G5b, Y562 karar 6) + UX-010: seans sürerken Ana Ekran'ın EN ÜSTÜNDE Kontrol'deki seans kartının AYNISI (geçen / kalan, çubuk,
  // Durdur + ACİL DURDUR) — aynı kanca, aynı sayaç: Ana Ekran "KALAN 30 dk" derken Kontrol 29:13 demez. Davranış aynen, yalnız yer.
  const kartAcilDurdurRef = useRef<View>(null);
  // Y212 · S-D67.11 (Kontrol ile AYNI kural): açılıştan SONRA başka istemcide / AI Pro'da başlatılan seans (WS'te YOK → VAR geçişi) benimsenir
  // — geç gelen veri: kart, seans sonradan gelince de çizilir. Açılıştaki seans kancanın `/session/active` okumasından gelir.
  const wsSeans = snapshot.activeTreatment?.isActive === true ? snapshot.activeTreatment : null;
  useSeansBenimseme({
    wsSeans, hastaAdi: snapshot.patient?.name || "", isActive: seansAktif, seansNesli, mesgul: loading || stopping, benimse,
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
  const hataBildirimi = (snapshot.notifications ?? []).some((n) => n?.level === "error" && n.read !== true);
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
  const cihazDurumu = { wsConnected: cihazBagli, donanim: donanimRozetDurumu(snapshot), veriGeldi: haveRealData };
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
  const ozet = hataBildirimi ? { ...ozetHam, ton: "tehlike" as const } : ozetHam;
  // UX-003 / 042 / 111: iş kartları yalnız BOŞTA — seans (kancada sürse de) / enerjili bobin varken ekranın işi izlemek ve durdurmak.
  // INC-A-41 eki (Y675 · R4a-10 GUV-1): STM belirsizken (A-59: belirsiz = ÇALIŞIYOR sayılır) boşta DEĞİL — uygulama boyu kilit, GES'le aynı kaynak.
  // INC-A-56 (3) MET-3: teyitsiz ACİL DURDUR'da da boşta DEĞİL (bobinler çalışıyor OLABİLİR — backend teyitten bağımsız running:false yayınlar).
  const bosta = !kancaSeansi && !hardwareRunning && donanimBelirsiz !== true && !estopTeyitsiz;
  const { navigateTo, setSelectedPatient, kontrolHafizasi, gecmisSekmesiIste } = useAppNav();
  const yeniKayitAc = useYeniKayitAc();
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
  const { gozlem, kapat: gozlemKapat, kendiDurdurmaBasildi, kendiDurdurmaGeriAl } = useGozlemNotuKenari({
    isActive: seansAktif,
    treatment,
    patientName: snapshot.patient?.name || "",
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
  const { isCompact } = useResponsive();
  // Geç gelen veri: listeler bağlantı gelince ve seans / sürüş bitince yeniden okunur (S-242.5).
  const tazele = `${wsConnected}|${hardwareRunning}`;
  // INC-A-38 + DOG-3: sayfalı istek (limitsiz /patients tüm tabloyu deşifre eder); kapsam aşağıda istemcide süzülür.
  const hamHastalar = useAnaEkranListesi<AnaHasta>(
    arastirmaProfili ? null : `/patients?limit=${ANA_LISTE_SAYFASI}`, true, ANA_LISTE_SAYFASI, tazele,
  );
  const hamDeneyler = useAnaEkranListesi<AnaSeans>(
    arastirmaProfili ? `/history/?limit=${ANA_LISTE_SAYFASI}` : null, false, ANA_LISTE_SAYFASI, tazele,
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
  const analizler = gorunenListe(hamAnalizler, kimlikVar, (a) => kapsamda(a, kapsam, myEmail), SON_ANALIZ_SAYISI);
  // Kartlar seansı BAŞLATMAZ: Kontrol'ü açar (sürüşten önce değerleri gösteren onay orada); seçilen hasta Kontrol'e taşınır.
  const seansAc = (h?: AnaHasta) => {
    if (h) setSelectedPatient(secilenHasta(h));
    navigateTo("control");
  };
  const deneyAc = () => {
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "aipro");
    navigateTo("control");
  };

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
              {[snapshot.patient.name, snapshot.patient.species, sahipYazisi(t, snapshot.patient.owner, userMode)].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          <SessionProgressCard
            isActive
            mode={seansKarti.mode}
            elapsedSec={elapsedSec}
            remainingSec={remainingSec}
            // INC-A-31 (VG-2, D1.70): seans ortasında süre değişince toplam mutabakattan (geçen + kalan); süresizde kaydın değeri.
            durationSec={seansKarti.durationSec > 0 ? elapsedSec + remainingSec : seansKarti.durationSec}
            frequencyHz={seansKarti.frequencyHz}
            intensityMt={seansKarti.intensityMt}
            // INC-A-31 (VG-2): CANLI ölçüm önce — benimseme anındaki kopya seans boyunca donmasın. INC-A-39 (2): canlı durum VARKEN yalnız onun
            // değeri — ölçüm DÜŞÜNCE (sensör sustu, D1.76 → null) "—"; `??` benimseme kopyasına düşüp eski mT'yi ölçülmüş gibi gösteriyordu (D1.89).
            measuredIntensityMt={wsSeans ? wsSeans.measuredIntensityMt ?? null : seansKarti.measuredIntensityMt ?? null}
            measuredPeakMt={wsSeans ? wsSeans.measuredPeakMt ?? null : seansKarti.measuredPeakMt ?? null}
            dutyTemsilYuzde={wsSeans ? wsSeans.dutyTemsilYuzde ?? null : null}
            odakDozMt={wsSeans ? wsSeans.odakDozMt ?? null : null}
            odakBobinSayisi={wsSeans ? wsSeans.odakBobinSayisi ?? null : null}
            bobinFrekanslari={coils.filter((c) => c.running).map((c) => c.frequencyHz)}
            baslatmaTuru={seansKarti.baslatmaTuru ?? null}
            hedef={seansKarti.hedef ?? null}
            onStop={kartDurdur}
            onEmergencyStop={emergencyStop}
            loading={sessionStopping}
            stopping={stopping}
            stale={telemetryStale || !wsConnected || sessionUnverified(snapshot, haveRealData)}
            acilDurdurRef={kartAcilDurdurRef}
          />
          <KendiDurdurmaIsareti hedef={kartAcilDurdurRef} />
        </View>
      ) : null}
      {/* INC-A-49 (UX-001 +087): gözlem notu satırı seans kartının YERİNDE — güvenlik koşulları penceresiyle AYNI (`useGozlemNotuKenari`:
          teyitsiz durdurmada / mandalda not yok · `useGozlemNotuGosterilebilir`: enerjili bobinde, canlı seansta, STM belirsizken YOK). */}
      {gozlem !== null && acikNot !== gozlem && gozlemGosterilebilir ? (
        <View style={styles.gozlemSatiri} testID="ana-gozlem-satiri">
          <TouchableOpacity style={styles.gozlemSatirAc} onPress={() => setAcikNot(gozlem)} testID="ana-gozlem-satiri-ac"
            accessibilityRole="button">
            <Text style={styles.gozlemSatirYazi}>{arastirmaProfili ? t("hasta.gozlem.satirAcNumune") : t("hasta.gozlem.satirAc")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.gozlemSatirAtla} onPress={gozlemKapat} testID="ana-gozlem-satiri-atla"
            accessibilityRole="button" accessibilityLabel={t("hasta.gozlem.satirAtla")}>
            <Text style={styles.gozlemSatirAtlaYazi}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {/* BG79 · Y777: elektrik kesintisinde yarıda kalan seansın tek satırı (Seans ekranıyla aynı bileşen; kimliksizken adsız). */}
      <InterruptedSessionNotice idle={!seansAktif && !hardwareRunning && !tanitimAcik} connected={wsConnected} profile={userMode} showName={kimlikVar} />
      {/* UX-008 + UX-007 (B2): TEK cihaz satırı — bağlantı rozeti (SHP-6 / UX-101 renkleri AYNEN) + özet + "Ayrıntı ▸". */}
      <View style={styles.cihazSatiri} testID="ana-cihaz-durumu">
        <View style={[styles.wsBadge, (!cihazBagli || kartYok) && styles.wsBadgeOff, eslesmemisGoster && styles.wsBadgeEslesmemis]}>
          <Wifi size={12} color={eslesmemisGoster ? colors.danger : cihazBagli && !kartYok ? "#22c55e" : "#f59e0b"} />
          <Text style={[styles.wsText, (!cihazBagli || kartYok) && styles.wsTextOff, eslesmemisGoster && styles.wsTextEslesmemis]}>
            {eslesmemisGoster ? t("ana.rozetEslesmemis") : kartYok ? t("ana.rozetCihazYok") : cihazBagli ? t("ana.rozetCanli") : t("ana.rozetCevrimdisi")}
          </Text>
        </View>
        <Text
          style={[styles.cihazOzet, isCompact && styles.cihazOzetDar, ozet.ton === "uyari" && styles.ozetUyari, ozet.ton === "tehlike" && styles.ozetTehlike]}
          // P8 (INC-A-39 (3)): satır sınırı YOK — EN uzun özet kırpılmaz, sarar.
          testID="ana-cihaz-ozeti"
        >
          {ozet.metin}
        </Text>
        <Pressable
          testID="ana-ayrinti"
          accessibilityRole="button"
          accessibilityLabel={t("ana.cihaz.ayrintiEtiketi")}
          accessibilityState={{ expanded: ayrintiAcik }}
          onPress={() => setAyrintiSecimi({ acik: !ayrintiAcik, calisirken: hardwareRunning })}
          style={styles.ayrintiDugme}
        >
          <Text style={styles.ayrintiYazi}>{ayrintiAcik ? t("ana.cihaz.ayrintiGizle") : t("ana.cihaz.ayrintiGoster")}</Text>
        </Pressable>
      </View>

      {/* GY-3 + X-1: kat KAPALIYKEN okunmamış hata bildirimi ve Wi-Fi göç / parola uyarısı katın dışında (açıkken içerde, tek kez). */}
      {!ayrintiAcik && (hataBildirimi || gocUyarisi) ? (
        <View style={styles.katDisi} testID="ana-kat-disi">
          {hataBildirimi ? <NotificationCenter maxVisible={4} compact /> : null}
          {gocUyarisi ? <GatewayStatusPanel /> : null}
        </View>
      ) : null}

      {/* UX-003 / UX-111 (veteriner) · UX-042 (araştırma) · UX-071 (hiç kayıt yok): BOŞTA iş kartları. */}
      {bosta ? (
        <View style={[styles.isIzgara, isCompact && styles.isIzgaraDar]} testID="ana-is-kartlari">
          <View style={[styles.isSol, isCompact && styles.isSutunDar]}>
            <YeniSeansKarti
              arastirma={arastirmaProfili}
              ikincil={kartYok}
              ipucu={arastirmaProfili ? t("ana.yeniDeney.aciklama") : t("ana.kontrolPanelinden")}
              onBaslat={arastirmaProfili ? deneyAc : () => seansAc()}
            />
            {arastirmaProfili ? (
              ilkKurulumMu(hamDeneyler) ? (
                <KarsilamaKarti arastirma onEkle={yeniKayitAc} onBaslat={deneyAc} />
              ) : (
                <SonDeneylerKarti durum={deneyler} kimlikIstemi={kartKimlikIstemi} onTumu={() => gecmiseGit("seanslar")} />
              )
            ) : ilkKurulumMu(hamHastalar) ? (
              <KarsilamaKarti arastirma={false} onEkle={yeniKayitAc} onBaslat={() => seansAc()} />
            ) : (
              <SonHastalarKarti
                durum={hastalar}
                kimlikIstemi={kartKimlikIstemi}
                onSeans={seansAc}
                onTumu={() => navigateTo("patients")}
                onEkle={yeniKayitAc}
              />
            )}
          </View>
          {arastirmaProfili ? (
            <View style={[styles.isSag, isCompact && styles.isSutunDar]}>
              <SonAnalizlerKarti durum={analizler} kimlikIstemi={kartKimlikIstemi} onTumu={() => gecmiseGit("yapayZeka")} />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Seans kartı YOKKEN enerjili donanım (AI Pro / başka istemci / fiziksel — seans bağlamı dışı) ya da henüz benimsenmemiş seans:
          durum kartı. UX-010: seans kartı üstteyken çizilmez. SHP-12 b: boş hasta alanı tek başına "·" / "Sahip:" bırakmaz. */}
      {!seansKarti && hardwareRunning ? (
        <Card style={styles.treatmentCard}>
          <View style={styles.cardHeader}>
            <Clock color={colors.success} size={22} />
            <Text style={styles.cardTitle}>{t("ana.aktifSeans")}</Text>
            <View style={styles.activeDot} />
          </View>
          <Text style={styles.patientName}>{at.isActive ? (modEtiketi(t, at.mode) || t("ana.aktifSeans")) : t("ana.donanimCalisiyor")}</Text>
          <Text style={styles.body}>
            {at.isActive
              ? t("ana.calisanBobinKalan", { count: runningCount, kalan: at.remainingMin })
              : t("ana.calisanBobinDisi", { count: runningCount })}
          </Text>
          {snapshot.patient?.name ? (
            <Text style={styles.body} testID="ana-durum-hasta">
              {[snapshot.patient.name, snapshot.patient.species, snapshot.patient.breed].filter(Boolean).join(" · ")}
            </Text>
          ) : (
            // Enerjili donanım hasta bağlamı DIŞINDA (AI Pro / başka istemci / fiziksel) — eski "Hasta Özeti" kartının bilgisi burada sürer.
            <Text style={styles.body} testID="ana-durum-hasta">{t("ana.aktifHastaYok")}</Text>
          )}
          {snapshot.patient?.name && snapshot.patient.owner ? (
            // INC-A-37: araştırmada `owner` örneğin GRUBU (E:G5-H UX-040) → "Grup: …"; klinikte "Sahip: …" AYNEN.
            <Text style={styles.body}>
              {arastirmaProfili ? t("hasta.kart.grup", { grup: snapshot.patient.owner }) : `${t("hasta.kart.sahip")}${snapshot.patient.owner}`}
            </Text>
          ) : null}
        </Card>
      ) : null}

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

      {/* Ölçüler: donanım çalışırken her zaman; boşta yalnız "Ayrıntı"da (UX-007: boşta 0 Hz / — kartları yok).
          SHP-12 b: kartlar TEK sıra (3) — "Kalan Süre" seans kartında ve durum kartının "Kalan: N dk" satırında (eskiden 3 + 1 diziliyordu). */}
      {hardwareRunning || ayrintiAcik ? (
        <>
          {/* UX-101: bağlantı yokken ölçümler soluk + son bilinen zaman. */}
          {baglantiYok && <Text style={styles.sonBilinen}>{sonBilinen}</Text>}
          <View style={baglantiYok && styles.soluk} testID="ana-olcumler">
            <ResponsiveGrid>
              <MetricCard label={t("ana.aktifFrekans")} value={`${at.frequencyHz || 0} Hz`} tone={colors.primary} />
              {/* D1.89 · B-6.27: etiket HANGİ sayının gösterildiğini söyler (ölçülen / kayıt / AI Pro duty); yoksa "—". */}
              <MetricCard label={YOGUNLUK_ETIKETI[yogunluk.tur]} value={yogunluk.deger} tone={colors.warning} />
              {/* Seans kartı YOKKEN sürdüğü görülen (henüz benimsenmemiş) seansın kalan süresi — kart varken kalan süre YALNIZ kartta (UX-010). */}
              {at.isActive && !seansKarti ? (
                <MetricCard label={t("ana.kalanSure")} value={t("ana.dakika", { dk: at.remainingMin || 0 })} tone={colors.success} />
              ) : null}
              <MetricCard label={t("ana.bagliBobin")} value={`${connectedCount} / ${coilTotal}`} tone={colors.magenta} />
            </ResponsiveGrid>
          </View>
        </>
      ) : null}

      {ayrintiAcik ? (
        <View style={styles.ayrintiIcerik} testID="ana-ayrinti-icerik">
          {/* Bağlantı rozetleri (eski ilk satır) — ayrıntıda AYNEN. */}
          <View style={styles.statusRow}>
            {/* INC-A-5 (UX-101): bağlantı yokken ağ geçidinin durumu da bilinmez — bayat "online" YEŞİL kalmaz (Donanım rozetiyle aynı). */}
            <StatusPill label={t("ana.cihazAgi")} state={baglantiYok ? "warning" : snapshot.gateway} />
            {/* ⚠️ "Sistem" (MQTT) rozeti YALNIZ ESP kuruluysa çizilir (Y230 BE 3: tek kaynak backend'in ESP-etkin bilgisi). */}
            {espEtkinMi(snapshot) && <StatusPill label="ESP / MQTT" state={snapshot.mqtt} />}
            {/* TD1: kart bağlı ama yazılımı uyumsuzsa "Donanım" YEŞİL OLMAZ · UX-101: bağlantı yokken uyarı rengi. */}
            <StatusPill label={t("ana.donanim")} state={baglantiYok ? "warning" : donanimRozetDurumu(snapshot)} />
            {/* İNTERNET — NÖTR BİLGİ, ARIZA DEĞİL (cihaz internetsiz tam çalışır; internet yalnız uzaktan erişim içindir). */}
            {snapshot.internet === "offline" && (
              <View style={styles.internetYok}>
                <Text style={styles.internetYokText}>{t("ana.internetYok")}</Text>
              </View>
            )}
          </View>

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

          {/* Bildirimler + Sistem Bilgileri + Ağ geçidi (UX-008: paneller yalnız Ana Ekran'da katlanır — panellerin kendisi AYNEN). */}
          <View style={styles.bottomGrid}>
            <View style={styles.bottomLeft}>
              {/* [S4 adım 3] 8 → 4: kompakt liste kaydırılmıyor; tam listeye üst bardaki zilden ulaşılır. */}
              <NotificationCenter maxVisible={4} compact />
            </View>
            <View style={styles.bottomRight}>
              <SystemInfoPanel />
              <GatewayStatusPanel />
            </View>
          </View>
        </View>
      ) : null}

      <ObservationNotesModal
        visible={gozlem !== null && acikNot === gozlem && gozlemGosterilebilir}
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
  // INC-A-49 (UX-001): isteğe bağlı gözlem notu satırı (≥ dokunma hedefi) — Kontrol'deki satırla aynı görünüm
  gozlemSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border,
    backgroundColor: "#0f172a" },
  gozlemSatirAc: { flex: 1, minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md },
  gozlemSatirYazi: { color: colors.text, fontSize: typography.body, fontWeight: "600" },
  gozlemSatirAtla: { minHeight: touch.min, minWidth: touch.min, alignItems: "center", justifyContent: "center" },
  gozlemSatirAtlaYazi: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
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

  // [S2 adım 5 / ekranA-2] `minWidth: 0` + `flexShrink`: kart kaptan TAŞMAZ (768 px tablette kart-içi düğme kırpılıyordu).
  treatmentCard: { flexShrink: 1, minWidth: 0, gap: spacing.md },

  // UX-008 / UX-007: tek cihaz satırı + katlı ayrıntı.
  cihazSatiri: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  cihazOzet: { flexShrink: 1, flexGrow: 1, flexBasis: rs(160), color: colors.text, fontSize: typography.body, fontWeight: "700" },
  // INC-A-79 (2) · DA-50 (araştırmada da): en az genişlik yoksa satır hiç kırılmıyor, özet 41 birime sıkışıp dört satır oluyordu; varken "Ayrıntı" alt satıra iner.
  cihazOzetDar: { minWidth: rs(160) },
  ozetUyari: { color: colors.warning },
  ozetTehlike: { color: colors.danger },
  ayrintiDugme: { minHeight: touch.min, minWidth: touch.min, paddingHorizontal: spacing.sm, justifyContent: "center" },
  ayrintiYazi: { color: colors.primary, fontSize: typography.body, fontWeight: "700" },
  ayrintiIcerik: { gap: spacing.md },
  katDisi: { gap: spacing.md },
  // UX-003 / 042: iş kartları — geniş ekranda iki sütun (taslak ana-{V,A}-ideal), darda alt alta.
  isIzgara: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, alignItems: "flex-start" },
  isIzgaraDar: { flexDirection: "column", alignItems: "stretch", flexWrap: "nowrap" },
  // INC-A-79 (1): `nowrap` + `auto` BİRLİKTE gerekli (Yoga ölçümü 360 / 384 / 412) — yalnız `nowrap` 0 yükseklikte kalır, yalnız `auto` kartları
  // dar çizer. BG54: araştırmada da — alt alta iki sütunun `flexBasis`i YÜKSEKLİK sayılıyor, «Son analizler» «Son deneyler»in altını örtüyordu.
  isSutunDar: { flexBasis: "auto", flexGrow: 0, flexShrink: 0 },
  isSol: { flexGrow: 1.6, flexShrink: 1, flexBasis: rs(320), minWidth: 0, gap: spacing.lg },
  isSag: { flexGrow: 1, flexShrink: 1, flexBasis: rs(260), minWidth: 0, gap: spacing.lg },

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
