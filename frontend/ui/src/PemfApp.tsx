// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import { View, ActivityIndicator } from "react-native";
import { AppShell } from "@/components/ui/AppShell";
import { DashboardScreen } from "@/screens/DashboardScreen";
// B4 (G5b-1a): Geçmiş kabuğu küçük (sekme çubuğu) → EAGER; içerik ekranları onun içinde TEMBEL (`tembelEkranlar`).
import { HistoryScreen } from "@/screens/HistoryScreen";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { colors } from "@/theme/tokens";
import { RouteKey } from "@/types/domain";
import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import { canAccess, varsayilanRota } from "@/config/access";
import { useTranslation } from "react-i18next";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { markScreenChange } from "@/hooks/useTapGuard";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { OperatorProvider } from "@/context/OperatorContext";
import { EntitlementProvider } from "@/context/EntitlementContext";
import { AccessProvider } from "@/context/AccessContext";
import { AuthScreen } from "@/screens/AuthScreen";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";
import { LaunchNoticeRow } from "@/components/ui/LaunchNotice";
import { ClinicInvites } from "@/components/domain/team/ClinicInvites";
import { useKeyboard } from "@/hooks/useKeyboard";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { tembelEkranlar } from "@/lazyScreens";
import { lazyScreen } from "@/utils/lazyScreen";
import { FirstLoginForm, adKlinikAtlandiMi, adKlinikSorulsunMu } from "@/components/domain/FirstLoginForm";
import { OgreticiProvider } from "@/tutorial/TutorialContext";
import { TutorialLayer } from "@/tutorial/TutorialLayer";
import { TourRecommend } from "@/tutorial/TourRecommend";
import { bolumleriKaydet } from "@/tutorial/sections";
import { LeaveGuard } from "@/hooks/useBackKey";
import { useNoticeTap } from "@/hooks/useNoticeTap";
import { useOpenRoute } from "@/hooks/useOpenRoute";
import { forgetDeviceData, onDeviceDataForgotten } from "@/services/deviceData";
import { clearReportCache } from "@/services/reportCache";
import { useSessionEndNotice } from "@/hooks/useSessionEndNotice";
import { useUnpaired } from "@/hooks/useUnpaired";
import { hasHeldForm } from "@/utils/heldPatientForm";
import { useTanitimDurumu, useTanitimEngeli } from "@/tutorial/tourCard";

// audit B-6.1: code-splitting — ilk-boyama (Welcome/Dashboard) EAGER; ağır/nadir ekranlar LAZY. KP-5 (Y279): `import()` fabrikaları
// `tembelEkranlar` küçük modülünde (jest `import()` çalıştıramaz — gerekçeli etiket orada); burada yalnız `lazyScreen` bağlanır.
const ControlScreen = lazyScreen(tembelEkranlar.ControlScreen);
const DemaSimulatorScreen = lazyScreen(tembelEkranlar.DemaSimulatorScreen);
const KpiDashboardScreen = lazyScreen(tembelEkranlar.KpiDashboardScreen);
const SensorMonitorScreen = lazyScreen(tembelEkranlar.SensorMonitorScreen);
const PatientScreen = lazyScreen(tembelEkranlar.PatientScreen);
const AiHubScreen = lazyScreen(tembelEkranlar.AiHubScreen);
const SettingsScreen = lazyScreen(tembelEkranlar.SettingsScreen);

bolumleriKaydet(); // SHP-23 / INC-A-64 (1): öğretici bölümleri tek noktadan, uygulama yüklenirken bir kez

/**
 * İLK AÇILIŞ SIRASI — TEK YER (istem 136A G8.1; UX-020 → UX-071 → SHP-23): profil seçildikten sonra (1) UX-020 ilk giriş "Adınız · Kliniğiniz"
 * (E:G5b-5 bileşeni; hesap profili BİLİNİYOR ve eksikse — çevrimdışı oturumda profil bilinmez → sorulmaz; "Şimdi değil" bir daha sormaz),
 * (2) o bitince SHP-23 tanıtım önerisi (yalnız oynatılacak bölüm varken). UX-071 karşılama kartları ekranın İÇERİĞİDİR (Ana Ekran / kapı).
 * GEÇ GELEN VERİ (INC-A-46): karar her çizimde hesap profilinden — profil sonradan gelirse yeniden hesaplanır; bileşen ön doldurmayı yeniler.
 * Kart içerik akışında (pencere DEĞİL) → kabuğun ACİL DURDUR'u her an erişilebilir.
 * INC-A-62 (7) (DG-9): cihaz çalışırken / durumu belirsizken / durdurma teyitsizken ve tanıtım açıkken İKİSİ DE ÇİZİLMEZ — en üstte seans
 * kartı ve Durdur kalır (Y562 karar 6); durum geçince kart geri gelir.
 * Tasarım s. 10, 79, 113: yalnız profilin AÇILIŞ ekranında çizilir (`visible`); bileşen öteki ekranlarda da kurulu kalır → yazılan ad silinmez.
 */
/** Dışa açık YALNIZ test için (`__tests__/PemfApp.G81.firstStartOrder`). */
export function IlkAcilisSirasi({ visible = true }: { visible?: boolean }) {
  const { userMode } = useUserMode();
  const { session } = useAuth();
  const [atlandi, setAtlandi] = useState<boolean | null>(null);
  // DG-13: "bitti" profil başına — veterinerde yanıtlanan kart araştırmanın eksik kurumunu sorulmuş saymaz.
  const [bitenler, setBitenler] = useState<UserMode[]>([]);
  const { snapshot, gercekSnapshot, donanimBelirsiz } = useLiveData();
  const engel = useTanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);
  const { acik: tanitimAcik } = useTanitimDurumu();
  useEffect(() => {
    let iptal = false;
    void adKlinikAtlandiMi().then((a) => {
      if (!iptal) setAtlandi(a);
    });
    return () => {
      iptal = true;
    };
  }, []);
  const profil = session?.profile;
  if (!userMode || tanitimAcik || engel === "gercekSuruyor" || engel === "teyitsiz") return null;
  const adSor = profil !== undefined && atlandi === false && !bitenler.includes(userMode) && adKlinikSorulsunMu(profil, userMode, false);
  // key: profil yerinde değişince (Y339) kart yeniden kurulur — klinik kutusuna yazılan ad "Kurumunuz" kutusuna taşınmaz.
  if (adSor) return <FirstLoginForm key={userMode} kip={userMode} profil={profil} visible={visible} onBitti={() => setBitenler((b) => [...b, userMode])} />;
  return atlandi === null || !visible ? null : <TourRecommend />;
}

/** İlk açılış satırları (tasarım s. 10, 79, 113, 146): yedek anahtarı + ad / kurum ya da tanıtım, yan yana ve yalnız profilin açılış ekranında. */
function LaunchNotices({ visible }: { visible: boolean }) {
  const { acik: keyboardOpen } = useKeyboard();
  return (
    <LaunchNoticeRow>
      <RecoveryCodeBanner visible={visible} klavyeAcik={keyboardOpen} />
      <ClinicInvites visible={visible} />
      <IlkAcilisSirasi visible={visible} />
    </LaunchNoticeRow>
  );
}

/** DA-26: telefon bildirimine dokunuş → ekran (`AppNavProvider`'ın içinde olmalı; hiçbir şey çizmez). */
function BildirimDokunmasi({ profil, onAcildi }: { profil: UserMode; onAcildi: (rota: RouteKey) => void }) {
  useNoticeTap(profil, onAcildi);
  return null;
}

/** BG14: "seans tamamlandı / durduruldu" iletisi — cihazı süren profillerde, hangi ekran açık olursa olsun (hiçbir şey çizmez). */
function SeansSonuIletisi() {
  useSessionEndNotice();
  return null;
}

/**
 * BG90: bu telefonun eşleşmesi kaldırıldı → açık ekran (hasta adları) yerinde kalmaz; seçili hasta düşer, ekran yeniden kurulur. İki koşul
 * birlikte ve hangi sırada gelirse gelsin (geç gelen veri): "eşleştirilmemiş" yanıtı + kapalı soket — başka cihazın yanıtı canlı bağlantıyla açık
 * ekranı bozmaz. Reddedilen soket 30 sn'de bir yeniden açılıp kapanır → kayıp başına BİR kez. Bağlantı başka cihaza geçince de aynısı
 * (`services/deviceData`, DA-57).
 */
function PairingLossGuard({ onLost }: { onLost: () => void }) {
  const { wsConnected, gercekWsConnected } = useLiveData();
  const { silinenHastayiBirak } = useAppNav();
  const unpaired = useUnpaired();
  const connected = gercekWsConnected ?? wsConnected;
  const handled = useRef(false);
  useEffect(() => onDeviceDataForgotten(() => {
    silinenHastayiBirak?.("hepsi");
    onLost();
  }), [silinenHastayiBirak, onLost]);
  useEffect(() => {
    if (!unpaired) handled.current = false;
    if (!unpaired || connected || handled.current) return;
    handled.current = true;
    forgetDeviceData();
  }, [unpaired, connected]);
  return null;
}

function MainRouter() {
  useTranslation(); // dil değişince yeniden çiz
  const { userMode } = useUserMode();
  const { session } = useAuth();
  // SHP-23 (1): tanıtım açılınca / kapanınca ekranlar YENİDEN KURULUR — tanıtımda yüklenen örnek listeler kapanınca gerçek veriyle yeniden
  // okunur (geç gelen veri; ekranların kendi tazeleme anahtarları tanıtım geçişini görmez).
  const { nesil: tanitimNesli } = useTanitimDurumu();
  // ⚠️ `null` = rota henüz seçilmedi → profilin AÇILIŞ rotası kullanılır (aşağıda).
  // Sabit "dashboard" ile başlamak, o rotanın kapalı olduğu pet_owner profilinde
  // yedeğe düşüp yine "dashboard"a dönmek demekti (2026-09-12'de kaldırıldı).
  const [activeRoute, setActiveRoute] = useState<RouteKey | null>(null);
  const goTo = useCallback((route: RouteKey) => { markScreenChange(); setActiveRoute(route); }, []);
  const openRoute = useOpenRoute(activeRoute, setActiveRoute);
  // DA-26: bildirim, o an AÇIK olan ekranı isterse ekran yeniden kurulur (sekme / bölüm isteği yalnız kurulurken okunur). Seans ekranı
  // yeniden kurulmaz — istenen sekmesi yok, süren seansın kartı yerinde kalır.
  const [istekNesli, setIstekNesli] = useState(0);
  const bildirimdenAcildi = useCallback((rota: RouteKey) => {
    if (rota !== "control") setIstekNesli((n) => n + 1);
  }, []);

  const [pairingLosses, setPairingLosses] = useState(0);
  const pairingLost = useCallback(() => setPairingLosses((n) => n + 1), []);
  // BG81: oturum bitince yarım kalan hasta formu varsa (aynı hesap + aynı profil) açılış ekranı Hastalar — form orada geri açılır.
  if (userMode && activeRoute === null && hasHeldForm(session?.email, userMode)) setActiveRoute("patients");

  if (!userMode) {
    return <><LeaveGuard /><WelcomeScreen /></>;
  }

  // Profil bu rotaya erişemiyorsa AÇILIŞ rotasına düş. TEK KAYNAK: config/access
  // (PemfApp + AppShell tutarlı) → yanlış profile cihaz/tedavi ekranı sızmaz.
  // ⚠️ YEDEK ROTA ARTIK SABİT DEĞİL: "dashboard" her profilde yok (bkz. varsayilanRota).
  // Sabit bıraksaydık pet_owner erişemediği bir rotaya düşer ve BOŞ EKRAN görürdü.
  const acilis = varsayilanRota(userMode);
  const effectiveRoute =
    openRoute && canAccess(userMode, openRoute) ? openRoute : acilis;

  // INC-A-56 (1): etkin profil — ev sahibinde kendiliğinden seçilen hayvan profil menüsüyle geçilen başka profilde GEÇERSİZ.
  return (
    <AppNavProvider navigateTo={goTo} profil={userMode} route={effectiveRoute}>
    <BildirimDokunmasi profil={userMode} onAcildi={bildirimdenAcildi} />
    {canAccess(userMode, "control") ? <SeansSonuIletisi /> : null}
    <PairingLossGuard onLost={pairingLost} />
    <OgreticiProvider route={effectiveRoute}>
    {/* SHP-23 (1): öğretici katmanı kabuğu SARAR — şerit içeriği aşağı iter, karartmada ACİL DURDUR öğeleri DELİK (ölçülemezse karartma yok). */}
    <TutorialLayer>
    <AppShell activeRoute={effectiveRoute} onRouteChange={goTo}>
      <LaunchNotices visible={effectiveRoute === acilis} />
      {/* audit B-10.3: EKRAN-bazlı ErrorBoundary — bir ekran çökse bile nav-shell hayatta kalır
          (tüm uygulama beyaz-ekrana düşmez). key={route} → route değişince boundary sıfırlanır.
          ⚠️ Y339 (GY-B6, sahip 26-11): anahtar PROFİL + rota. Kabuktaki profil menüsü profili YERİNDE değiştirir; anahtar yalnız rota
          iken aynı rotadaki ekran yeniden KURULMUYOR, listeler yalnız kurulumda yüklendiği için önceki profilin listesi kalıyordu
          (sahip üç profilde de veteriner dilimini gördü). `X-PEMF-Profil` zaten eşzamanlı güncelleniyor (`setUserMode`). */}
      <ErrorBoundary key={`${userMode}:${effectiveRoute}:${tanitimNesli}:${istekNesli}:${pairingLosses}`}>
        <Suspense fallback={<View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}><ActivityIndicator size="large" color={colors.primary} /></View>}>
          {effectiveRoute === "dashboard"  ? <DashboardScreen /> : null}
          {/* Gate TEK KAYNAK: effectiveRoute yukarıda canAccess ile kapılandı → erişilemez rota buraya
              ulaşamaz. Ekstra kontrol gereksiz + tutarsız olurdu; hepsi effectiveRoute'a güvenir. */}
          {effectiveRoute === "control" ? <ControlScreen /> : null}
          {effectiveRoute === "sensors" ? <SensorMonitorScreen /> : null}
          {effectiveRoute === "gecmis" ? <HistoryScreen /> : null}
          {effectiveRoute === "patients" ? <PatientScreen /> : null}
          {effectiveRoute === "kpi" ? <KpiDashboardScreen /> : null}
          {effectiveRoute === "simulator" ? <DemaSimulatorScreen account={hesapAnahtari(session?.email)} /> : null}
          {effectiveRoute === "ai" ? <AiHubScreen /> : null}
          {effectiveRoute === "settings" ? <SettingsScreen /> : null}
        </Suspense>
      </ErrorBoundary>
    </AppShell>
    </TutorialLayer>
    </OgreticiProvider>
    </AppNavProvider>
  );
}

/** Giriş kapısı + hesap kapsamı. Dışa açık YALNIZ test için (CH1 yeniden kurulum kapısı: `__tests__/AuthGate.CH1.accountScope`). */
export function AuthGate() {
  const { session, loading, hesapEkleniyor, hesapEklemeVazgec, sessionEnded } = useAuth();
  if (loading) {
    // Saklı oturum kontrol edilirken kısa yükleme (splash; tavan `HYDRATE_SPLASH_CEILING_MS` = 6 sn).
    // ⚠️ L1-7.11 (O-9.1 · A-58 deseni): uygulama bobinler çalışırken yeniden açılırsa splash süresince de ACİL DURDUR olmalı —
    // Karşılama / Giriş ekranlarıyla AYNI `GlobalEmergencyStop` (görünürlük yalnız donanım durumuna bağlı; oturuma / yüklemeye /
    // kataloğa BAĞLANMAZ, Ö.4-Y8). `LiveDataProvider` en dışta → anlık görüntü splash'te de canlı. Kapı: AuthGate.L1_7_11.splashEstop.test.tsx
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator size="large" color={colors.primary} />
        <GlobalEmergencyStop />
        <LeaveGuard />
      </View>
    );
  }
  // Giriş yapılmadı → login/kayıt ekranı (backend, LiveDataProvider'ın discovery'siyle erişilebilir).
  if (!session) {
    return <><LeaveGuard /><AuthScreen sessionEnded={sessionEnded} /></>;
  }
  // Giriş yapıldı → profil seçimi + uygulama.
  // ⚠️ CH1 · Y151 (çoklu hesap): profil sağlayıcısı (`UserModeProvider`) hesap değişiminde SÖKÜLMEZ — profil seçimi hesaptan BAĞIMSIZ
  // ve kalıcı DEĞİL (sahip 07-07): geçiş onu sıfırlamaz, diske de yazmaz; `X-PEMF-Profil` aynen. "Hesap ekle" giriş ekranı da bu yüzden
  // sağlayıcının İÇİNDE. Altındaki ağaç (operatör + tüm ekranlar + kabuk) hesap anahtarıyla YENİDEN KURULUR: jeton rozeti, liste /
  // geçmiş / "Benim" kapsamı, operatör seçimi ve ekran önbellekleri önceki hesabın verisini bir an bile taşımaz.
  return (
    <UserModeProvider>
      {hesapEkleniyor ? (
        <><LeaveGuard /><AuthScreen hesapEkleme onVazgec={hesapEklemeVazgec} /></>
      ) : (
        /* AKTİF OPERATÖR (2026-08-08): tek makineyi paylaşan veterinerler kendi kimlikleriyle
           çalışsın. `sessionActive` → seans sürerken hareketsizlik kilidi ERTELENİR (hasta
           güvenliği: bobinler çalışırken operatörü PIN ekranına sokma). */
        <OperatorKapsayici key={hesapAnahtari(session.email)}>
          <MainRouter />
        </OperatorKapsayici>
      )}
    </UserModeProvider>
  );
}

/** CH1: uygulama ağacının hesap anahtarı — e-posta değişince (geçiş) ağaç yeniden kurulur. */
export function hesapAnahtari(eposta: string | null | undefined): string {
  return `hesap:${(eposta || "").trim().toLowerCase()}`;
}


/** `OperatorProvider`'a canlı seans durumunu geçirir (kilit ertelemesi için). INC-A-71 (3): GERÇEK seans — tanıtımın örneği kilidi ertelemez. */
function OperatorKapsayici({ children }: { children: React.ReactNode }) {
  const { snapshot, gercekSnapshot } = useLiveData();
  const seansAktif = !!(gercekSnapshot ?? snapshot)?.activeTreatment?.isActive;
  return <OperatorProvider sessionActive={seansAktif}>{children}</OperatorProvider>;
}

export function PemfApp() {
  useEffect(() => void clearReportCache(), []); // görüntüleyicide açıkken uygulama kapandıysa kalan rapor (#84 KVKK)
  return (
    <ErrorBoundary>
      {/* LiveDataProvider EN DIŞTA → discovery/WS login ekranında da aktif (backend erişilebilir).
          AuthProvider giriş-oturumunu yönetir; giriş yapılınca UserModeProvider + uygulama gelir. */}
      <LiveDataProvider>
        <AuthProvider>
          <EntitlementProvider>
            {/* 2.4.5: hesabın modül / rol hakları. Sunucuda kilit kapalıyken hiçbir şey sormaz ve hiçbir şeyi değiştirmez. */}
            <AccessProvider>
              <AuthGate />
            </AccessProvider>
          </EntitlementProvider>
        </AuthProvider>
      </LiveDataProvider>
    </ErrorBoundary>
  );
}
