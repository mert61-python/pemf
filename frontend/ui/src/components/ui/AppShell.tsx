// Author: mertaygn, cglrgrkn
import { ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, PanResponder } from "react-native";
import { Activity, BarChart3, Bell, BrainCircuit, History, LayoutDashboard, MoreHorizontal, Settings, SlidersHorizontal, Waves, Users, Heart, Stethoscope, FlaskConical, ChevronDown, LogOut, Check, Mail, CircleHelp, type LucideIcon } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "@/hooks/useResponsive";
import { useBackKey } from "@/hooks/useBackKey";
import { useFontScaleKey } from "@/hooks/useFontScaleKey";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { installedModes } from "@/services/installedProfiles";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { eslesmeDinle, eslesmeGerekliMi, eslesmeRehberiDinle } from "@/services/eslesmeDurumu";
import { colors, radius, spacing, typography, rf, rs, gradients, elevation, touch } from "@/theme/tokens";
import { ShellLayoutProvider } from "@/context/ShellLayoutContext";
import { IconButton } from "@/components/ui/IconButton";
import { KAV_BEHAVIOR_PENCERE, useKeyboard } from "@/hooks/useKeyboard";
import { RouteKey } from "@/types/domain";
import { useUserMode } from "@/context/UserModeContext";
import { useAuth } from "@/context/AuthContext";
import { canAccess, varsayilanRota } from "@/config/access";
import { useLiveData } from "@/context/LiveDataContext";
import { AuroraBackground } from "@/components/ui/AuroraBackground";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { useToast } from "@/components/ui/ToastProvider";
import { useAltTostBandi } from "@/components/ui/altTostBandi";
import { UpdateBanner } from "@/components/ui/UpdateBanner";
import { MobileUpdateBanner } from "@/components/domain/MobileUpdateBanner";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";
import { backendBuMakinede } from "@/services/backendKonumu";
import { SurumFarkiBanner } from "@/components/domain/SurumFarkiBanner";
import { KayitDbBandi } from "@/components/domain/KayitDbBandi";
import { AlanSensoruBandi } from "@/components/domain/AlanSensoruBandi";
import { StmUyumBandi } from "@/components/domain/StmUyumBandi";
import { VeriKokuAgBandi } from "@/components/domain/VeriKokuAgBandi";
import { EstopMandalBandi } from "@/components/ui/EstopMandalBandi";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { ModalEmergencyStop } from "@/components/ui/ModalEmergencyStop";
import { useKendiDurdurmaKaydi } from "@/components/ui/KendiDurdurmaKontrolu";
import type { Olculebilir } from "@/utils/gorunurAlan";
import { ScrollToProvider, scrollAreaTo, type ScrollArea } from "@/context/ScrollToContext";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { useOperatorOptional } from "@/context/OperatorContext";
import { HesapMenusu } from "@/components/domain/HesapMenusu";
import { JetonRozeti } from "@/components/ui/JetonRozeti";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import { TanitimDugmesi } from "@/ogretici/TanitimDugmesi";
import { TanitimlarPenceresi } from "@/ogretici/TanitimlarPenceresi";
import { TopBandHeightContext } from "@/ogretici/topBandHeight";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

/** Uygulama ikonu — AuthScreen ile AYNI kaynak (assets/icon.png) → tek görsel kimlik. */
const APP_ICON = require("../../../assets/icon.png");

interface NavItem {
  key: RouteKey;
  label: string;
  icon: LucideIcon;
}

/** Navigasyon ögesi = ROTA (ekran açar) ‖ AKSİYON (ekran açmaz, iş yapar: çıkış).
 *  NEDEN "logout" bir RouteKey DEĞİL: RouteKey; routeMeta, PemfApp render-switch'i, canAccess ve
 *  swipe-gezinme zincirini besliyor. Çıkışı rota yapmak (a) var olmayan bir ekran için sahte
 *  başlık/render dalı eklemeyi gerektirir, (b) alt barda kaydırarak KAZARA oturum kapatmayı
 *  mümkün kılar. Aksiyon-ögesi ikisini de kapatır (swipe yalnız rota ögelerini gezer). */
/**
 * KAYAN ACİL DURDUR'UN GİZLENMESİ — D1.E02 · A-51 (sahip): YALNIZ ekran GERÇEKTEN kendi durdurma düğmesini çiziyorsa.
 *
 * ⚠️ ROTA ADINA GÖRE GİZLEME KALKTI. Eskiden "control"/"dashboard" rotalarında koşulsuz gizleniyordu (sahip bildirimi
 * 2026-09-12: "zaten bir sürü var" — fazlalık haklıydı). Ama ekran hata kartına düşünce ya da Ana Ekran'ın kendi
 * düğmesi STM kopunca kaybolunca ekranda HİÇ durdurma kontrolü kalmıyordu (ölçüldü, İG-6.2). Artık ekran düğmesinin
 * yanına `<KendiDurdurmaIsareti />` takar; işaret takılı değilse kayan düğme görünür (Ö.4-Y8: durdurma kaybolmaz).
 * Kapı: `AppShell.D1E02.gorunurDurdurma.test.tsx` (her rota + hata kartı + STM kopuşu + fazlalık karşıtı).
 */

type NavEntry = { kind: "route"; item: NavItem } | { kind: "action"; id: "logout"; label: string; icon: LucideIcon };

/** Ayarlar'dan SONRA gelen tek aksiyon ögesi (2026-08-06 sahip isteği: üç profilde de "Çıkış Yap"). */
const logoutOgesi = (t: TFunction): Extract<NavEntry, { kind: "action" }> => ({
  kind: "action",
  id: "logout",
  label: t("kabuk.cikis.baslik"),
  icon: LogOut,
});

// Görünürlük profile göre config/access (canAccess) ile filtrelenir; SIRA ve gruplama aşağıdaki MENU_DUZENI'nden (UX-072).
// UX-078 (Y562 karar 8): menü "Teşhis" DEMEZ (uyarı "ön değerlendirmedir, kesin tanı değildir") — "Yapay zekâ"; ev sahibinde "Kedim".
// Sayfa başlığı `kabuk.menu.akilliTeshis` = "Yapay zekâ ile ön değerlendirme" (sayfaBasliklari). Kapı: AppShell.UX078.adlar.test.tsx.
// UX-072: adlar işi söyler — Kontrol → "Seans" (araştırmada "Deney (AI Pro)"), araştırmada Yapay zekâ → "Analizler", ev sahibinde Hastalar →
// "Hayvanlarım". B4 (G5b-1a): Seans Geçmişi + AI Geçmişi TEK öğe "Geçmiş" (`gecmis`; sekmeleri GecmisScreen / config/access).
const navOgeleri = (t: TFunction, arastirma: boolean, evSahibi: boolean): NavItem[] => [
  { key: "dashboard", label: t("kabuk.menu.anaEkran"), icon: LayoutDashboard },
  { key: "control", label: arastirma ? t("kabuk.menu.deney") : t("kabuk.menu.seans"), icon: SlidersHorizontal },
  // ODD K-2: araştırmada menü "Örnekler" (sayfa başlığı zaten "Örnek / Denek Kayıtları").
  { key: "patients", label: evSahibi ? t("kabuk.menu.hayvanlarim") : arastirma ? t("kabuk.menu.ornekler") : t("kabuk.menu.hastalar"), icon: Users },
  { key: "ai", label: evSahibi ? t("kabuk.menu.kedim") : arastirma ? t("kabuk.menu.analizler") : t("kabuk.menu.yapayZeka"), icon: BrainCircuit },
  { key: "gecmis", label: t("kabuk.menu.gecmis"), icon: History },
  { key: "settings", label: t("kabuk.menu.ayarlar"), icon: Settings },
  { key: "sensors", label: t("kabuk.menu.sensorler"), icon: Activity },
  { key: "kpi", label: t("kabuk.menu.raporlar"), icon: BarChart3 },
  { key: "simulator", label: t("kabuk.menu.simulasyon"), icon: Waves },
];

/**
 * UX-072 (+109 / +111; Y562 karar 1, taslak `ZINCIR\ux\taslak\ux3\png\ana-{V,A,S}-ideal-1*`): menü 10 → 6 + "Daha fazla".
 *  - `ana`: kenar çubuğu / rayda SIRAYLA çizilen öğeler; kalan erişilebilir rotalar "Daha fazla ▸" altında (Sensörler · Raporlar · Simülasyon —
 *    seyrek işler; AI Geçmişi B4'ten beri Geçmiş'in sekmesi). Ev sahibinde kalan YOK → "Daha fazla" çizilmez.
 *  - `alt`: telefonun alt menüsü (UX-111: Ana Ekran · Seans · Hastalar · Geçmiş + "Daha Fazla" çekmecesi; ev sahibinde Kedim · Hayvanlarım ·
 *    Geçmiş · Ayarlar, "Daha Fazla" YOK — UX-109; çıkış profil menüsünde).
 * ERİŞİM burada DEĞİL: düzende olup profilin erişemediği rota çizilmez (`canAccess`), düzende olmayan erişilebilir rota "Daha fazla"ya düşer —
 * yeni bir rota menüden sessizce kaybolmaz. Kapı: AppShell.UX072.menuDuzeni.test.tsx.
 */
const MENU_DUZENI: Record<"klinik" | "evSahibi", { ana: RouteKey[]; alt: RouteKey[] }> = {
  klinik: {
    ana: ["dashboard", "control", "patients", "ai", "gecmis", "settings"],
    alt: ["dashboard", "control", "patients", "gecmis"],
  },
  evSahibi: {
    ana: ["ai", "patients", "gecmis", "settings"],
    alt: ["ai", "patients", "gecmis", "settings"],
  },
};

/** Düzendeki sıraya göre (erişilebilir olanlar) + düzende olmayan erişilebilirler (navOgeleri sırasıyla). */
function menuyuBol(ogeler: NavItem[], sira: RouteKey[]): { ana: NavItem[]; kalan: NavItem[] } {
  const ana = sira.flatMap((k) => ogeler.filter((o) => o.key === k));
  return { ana, kalan: ogeler.filter((o) => !sira.includes(o.key)) };
}

/**
 * ALT BARDA / RAYDA GÖRÜNEN kısa etiketler (sahip kararı 2026-09-04).  [S6/kabuk-5]
 * ⚠️ Yalnız GÖRÜNEN metin kısalır: `accessibilityLabel` ve kenar çubuğu TAM adı kullanmaya devam eder (ekran okuyucu + mevcut testler).
 * UX-072'den beri adlar zaten kısa; tek uzun ad araştırmanın "Deney (AI Pro)"su → "Deney".
 */
const kisaEtiketler = (t: TFunction, arastirma: boolean): Partial<Record<RouteKey, string>> =>
  arastirma ? { control: t("kabuk.menu.kisaDeney") } : {};

// Üst-bar profil-çipi/menüsü için profil meta.
// NOT: buradaki eski `researchOnly` bayrağı ÖLÜ koddu (hiçbir yerde okunmuyordu) ve üstündeki
// yorum ".edu şartı var" derken 30 satır aşağıdaki yorum "3 profil de açık" diyordu — gating'i
// okuyan geliştiriciyi yanıltıyordu. Açık-erişim BİLİNÇLİ sahip kararıdır (ödeme öncesi);
// gerçek kısıt `installedModes()`tir: masaüstü client yalnız KURULU profilleri sunar.
const profilListesi = (t: TFunction) => [
  { mode: "pet_owner" as const, label: t("kabuk.mod.evcilSahibi"), short: t("kabuk.mod.evcilKisa"), icon: Heart },
  { mode: "veterinarian" as const, label: t("kabuk.mod.veteriner"), short: t("kabuk.mod.veterinerKisa"), icon: Stethoscope },
  { mode: "researcher" as const, label: t("kabuk.mod.arastirma"), short: t("kabuk.mod.arastirmaKisa"), icon: FlaskConical },
];

interface AppShellProps {
  activeRoute: RouteKey;
  title: string;
  subtitle: string;
  onRouteChange: (route: RouteKey) => void;
  children: ReactNode;
}

export function AppShell({ activeRoute, title, subtitle, onRouteChange, children }: AppShellProps) {
  const { t } = useTranslation();
  const LOGOUT_ITEM = logoutOgesi(t);
  const { userMode, setUserMode } = useUserMode();
  const evSahibi = userMode === "pet_owner";
  const allNavItems = navOgeleri(t, userMode === "researcher", evSahibi);
  const KISA_ETIKET = kisaEtiketler(t, userMode === "researcher");
  const PROFILE_LIST = profilListesi(t);
  const responsive = useResponsive();
  const insets = useSafeAreaInsets();
  const tanitimBandi = useContext(TopBandHeightContext);
  const { logout, session, hesaplar } = useAuth();
  // CH1 · Y151: bu cihazda açık e-posta hesapları (etkin dahil). >1 iken "Çıkış Yap" TÜM hesaplardan çıkar → etiket bunu söyler.
  const hesapSayisi = hesaplar?.length ?? (session ? 1 : 0);
  const [hesapMenusuAcik, setHesapMenusuAcik] = useState(false);
  const { unreadCount, connectionQuality, reconnect, snapshot } = useLiveData();
  // Y226 (BE 2a): bağlantı, PC'deki uygulamanın BOŞTAKİ kapanışıyla koptu → kırmızı "bağlanılamıyor" yerine tek NÖTR satır.
  const pcKapandi = snapshot?.estopMandali?.aktif === true && snapshot?.estopMandali?.bostaKapanis === true;

  const [rehberAcik, setRehberAcik] = useState(false);
  const [changingDevice, setChangingDevice] = useState(false); // DA-57: rehber Ayarlar › "Başka cihaza bağlan" ile açıldı
  // LE1 (istem 68 · Y329): backend "bu cihaz eşleştirilmemiş" dediğinde rehber BİR KEZ kendiliğinden açılır; kapatılırsa şerit kalır
  // (telefon kilitlenmez — ACİL DURDUR eşleştirmesiz çalışır). Kodla eşleşince (`cihazaBaglan`) şerit kalkar.
  const [eslesmemis, setEslesmemis] = useState(eslesmeGerekliMi());
  const rehberKendiligindenAcildi = useRef(false);
  useEffect(() => {
    const dinleyici = (gerekli: boolean) => {
      setEslesmemis(gerekli);
      if (gerekli && !rehberKendiligindenAcildi.current) {
        rehberKendiligindenAcildi.current = true;
        setRehberAcik(true);
      }
    };
    const birak = eslesmeDinle(dinleyici);
    // LE2-1 (gerçek telefon 01-12): sinyal çoğu kez kabuk TAKILMADAN önce gelir (giriş / profil ekranında `discovery.ts` 401) →
    // dinleyici bir daha tetiklenmez; takılırken var olan sinyal de rehberi BİR KEZ açar. Kapı: AppShell.eslesmemis.LE1.test.tsx.
    if (eslesmeGerekliMi()) dinleyici(true);
    return birak;
  }, []);
  useEffect(() => eslesmeRehberiDinle((changing) => { setChangingDevice(changing); setRehberAcik(true); }), []); // DA-13: Kontrol'deki "eşleştirilmemiş" satırı da rehberi açar
  const { showToast } = useToast();
  const guardTeardown = useTeardownGuard();
  const fontScaleKey = useFontScaleKey();
  // D1.E02 · A-51: içerikteki ekran kendi acil durdurma düğmesini GERÇEKTEN çiziyor mu (işaret takılı mı).
  // UX-098: işaret `hedef` verdiyse (Ana Ekran) yalnız düğme bu kaydırma alanının görünür kısmındayken sayılır; alanın altını örten
  // bant (alt menü / klavye) `altOrtuRef`. Kaydırma, içerik ve boyut değişiminde `gorunurAlanDegisti` yeniden ölçtürür.
  const kaydirmaRef = useRef<ScrollView>(null);
  // DA-52: the open screen asks for one of its parts (Settings section) to be brought to the top.
  const scrollTo = useCallback((target: Olculebilir) => scrollAreaTo(kaydirmaRef.current as ScrollArea, target, spacing.md), []);
  const altOrtuRef = useRef(0);
  // INC-A-1: telefonda altta görünen tostun bandı da alanın altını örter (tost düğmeyi 3–4 sn gizler) → ölçü payı ikisinin büyüğü.
  const tostBandi = useAltTostBandi();
  const tostBandiRef = useRef(0);
  tostBandiRef.current = tostBandi;
  const {
    takili: kendiDurdurmasiVar,
    Saglayici: KendiDurdurmaSaglayici,
    degisti: gorunurAlanDegisti,
  } = useKendiDurdurmaKaydi(() => ({
    alan: kaydirmaRef.current as unknown as Olculebilir,
    altPay: Math.max(altOrtuRef.current, tostBandiRef.current),
  }));
  // Masaüstü client'ın kurduğu profiller (WelcomeScreen ile AYNI kaynak). null → kısıt yok (mobil).
  const installed = installedModes();
  // [S2/S5] Kabuk türü artık İÇERİK ve YÜKSEKLİK farkında: bottom (telefon) · rail (ikon şeridi:
  // tablet dikey, yatay telefon, dar PC penceresi) · sidebar (masaüstü). `desktop` adı ve anlamı
  // KORUNUR — alt bar, "Daha Fazla", E-stop ofseti ve içerik dolgusu aynı bayrağa bağlı kalır.
  const { shellKind } = responsive;
  const desktop = shellKind !== "bottom";
  const rail = shellKind === "rail";
  // SHP-12 a + SHP-14 l (Y551): tam kenar çubuğunda ACİL DURDUR çubuğu sol menünün ALTINDA; GES'in bildirdiği yükseklik kadar yer menü
  // listesinin altında ayrılır (dizüstü 768'de "Çıkış Yap" örtülmez — liste kaydırılır). Çubuk görünmezken yer 0.
  const menuAltiCubuk = shellKind === "sidebar";
  // SHP-14 l: kısa masaüstünde (dizüstü 1366 × 768) menü + çubuk BİRLİKTE sığsın — kenar çubuğu iç boşluğu ve öğe aralığı sıkılaşır
  // (dokunma hedefleri touch.min AYNEN). Yüksek ekranda ferah düzen aynen.
  const sikMenu = menuAltiCubuk && responsive.height < 900;
  const [acilDurdurYeri, setAcilDurdurYeri] = useState(0);
  // [S4] Klavye açıkken alt bar gizlenir ve ACİL DURDUR klavyenin ÜSTÜNE taşınır (gizlenmez).
  const klavye = useKeyboard();
  // Kaydırma alanının altını örten bant: telefonda alt menü (kısa ekranda alçak), klavye açıkken klavye; masaüstünde yok. Kayan ACİL
  // DURDUR'un ofseti (`bottomOffset` + güvenli alan) ve UX-098 görünürlük ölçümü (`altOrtuRef`) AYNI kaynağı kullanır.
  const altOrtu = desktop ? 0 : klavye.acik ? klavye.yukseklik : responsive.isShort ? rs(60) : rs(76);
  // INC-G1-3: ölçü payı alt GÜVENLİ ALANI da sayar (APK kenardan kenara: kök alt dolgu almaz, kaydırma alanı pencerenin altına dek uzanır;
  // alt menü ve kayan çubuk `insets.bottom`ı ekler, 3 tuşlu gezinmede ≈ 48 px) — eksikken menünün / sistem çubuğunun ARKASINDAKİ şerit
  // "görünür" sayılıyor, düğme örtülüyken kayan ACİL DURDUR gizleniyordu. Rayda / tablette sistem gezinme çubuğu da aynı pay.
  const olcuPayi = altOrtu + insets.bottom;
  altOrtuRef.current = olcuPayi;
  useEffect(() => {
    gorunurAlanDegisti(); // tost çıkınca / kalkınca, alt pay (klavye / güvenli alan) değişince yeniden ölç
  }, [tostBandi, olcuPayi, gorunurAlanDegisti]);
  // [S2] Ölçülen içerik genişliği → ResponsiveGrid/isCompact gerçek alandan karar verir.
  const [icerikGenislik, setIcerikGenislik] = useState<number | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  // SHP-23 (INC-A-58 (2)): "?" (bu ekranın tanıtımı) + profil menüsünde "Tanıtımlar" → bölüm listesi. Sağlayıcı / bölüm yoksa çizilmez.
  const ogretici = useOgretici();
  const tanitimEngeli = ogretici?.engel ? engelMetni(t, ogretici.engel) : null;
  const [tanitimlarAcik, setTanitimlarAcik] = useState(false);
  const profileMeta = PROFILE_LIST.find((p) => p.mode === userMode);
  const ProfileIcon = profileMeta?.icon ?? Heart;

  // Oto-eşleştirme görünür onayı (#11): config.setStoredDeviceId yeni/değişen cihaz
  // id'sinde "@pemf_just_paired" yazar. Mount'ta okuyup toast göster + bayrağı sil.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const paired = await AsyncStorage.getItem("@pemf_just_paired");
        if (!cancelled && paired) {
          showToast(t("kabuk.baglanti.otomatikEslesti"), "success");
          await AsyncStorage.removeItem("@pemf_just_paired");
        }
      } catch {
        /* ignore */
      }
    })();
    return () => { cancelled = true; };
  }, [showToast, t]);

  const navItems = allNavItems.filter(item => canAccess(userMode, item.key));
  const [showMore, setShowMore] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  // UX-072: kenar çubuğu / ray = ANA öğeler + açılır "Daha fazla"; etkin ekran "Daha fazla"nın içindeyse grup AÇIK çizilir (nerede olduğu görünsün).
  const menuDuzeni = MENU_DUZENI[evSahibi ? "evSahibi" : "klinik"];
  const { ana: anaOgeler, kalan: dahaOgeler } = menuyuBol(navItems, menuDuzeni.ana);
  const [dahaAcik, setDahaAcik] = useState(false);
  const dahaGorunur = dahaAcik || dahaOgeler.some((i) => i.key === activeRoute);
  // UX-111 / UX-109: alt menü = düzenin `alt` öğeleri (en çok 4) + kalan varsa "Daha Fazla" (5. yer). Ev sahibinde kalan yok → yalnız 4 öğe;
  // çıkış profil menüsünde (başlıktaki profil çipi — iki dokunuş, eskisi gibi).
  const { ana: primaryItems, kalan: moreRoutes } = menuyuBol(navItems, menuDuzeni.alt);
  // Sheet içeriği: kalan rotalar + EN SONDA (Ayarlar'dan sonra) Çıkış Yap.
  const moreEntries: NavEntry[] = [
    ...moreRoutes.map((item) => ({ kind: "route" as const, item })),
    LOGOUT_ITEM,
  ];
  // Yanan-sekme yalnız ROTA ögelerine bakar (aksiyonun "aktif" hâli yoktur).
  const moreActive = moreRoutes.some((i) => i.key === activeRoute);

  /**
   * TEK çıkış handler'ı — profil menüsü, kenar çubuğu ve "Daha Fazla" sheet'i AYNI yolu kullanır
   * (davranış sürüklenmesi olmasın).
   *  1) HASTA GÜVENLİĞİ: bobinler çalışıyorsa önce onay + durdurma (useTeardownGuard); durdurma
   *     teyit edilemezse çıkış İPTAL — operatör ACİL DURDUR'un olduğu ekranda kalır.
   *  2) Boştayken de onay: "Çıkış Yap" artık Ayarlar'ın hemen ardında duruyor → yanlış dokunuş
   *     riski var ve kazara çıkış, mobilde e-posta+şifre tekrarı demek.
   * (useCallback ile sarılmadı: memoize edilmiş bir çocuğa geçmiyor ve React-compiler lint'i bu
   *  bileşende mevcut memoizasyonu koruyamadığı için hata veriyordu — sade fonksiyon yeterli.)
   */
  const handleLogout = async () => {
    const ok = await guardTeardown(t("kabuk.cikis.eylemAdi"), {
      confirmWhenIdle: hesapSayisi > 1
        ? {
            // CH1 · Y151: etiket gerçeği söylesin — açık TÜM hesaplardan çıkılır.
            title: t("kabuk.cikis.tumHesaplar"),
            body: t("kabuk.cikis.tumHesaplarGovde", { hesapSayisi }),
            confirmLabel: t("kabuk.cikis.tumunden"),
          }
        : {
            title: t("kabuk.cikis.baslik"),
            body: t("kabuk.cikis.govde"),
            confirmLabel: t("kabuk.cikis.etiket"),
          },
    });
    if (!ok) return;
    setProfileMenuOpen(false);
    setShowMore(false);
    logout();
  };

  /** BG84 (Y777 (4)): seans sürerken profil değişimi çıkışla AYNI soruyu sorar — ekran değişince seansın kartı ve durdurma düğmesi gözden kaybolur. */
  const profilSec = async (mode: (typeof PROFILE_LIST)[number]["mode"]) => {
    setProfileMenuOpen(false);
    if (mode !== userMode && (await guardTeardown(t("ayarlar.profil.degistirmekEylem")))) setUserMode(mode);
  };

  // KÖK NEDEN FIX: panResponder useRef ile BİR KEZ oluşur → closure ilk render'ın activeRoute'unu
  // (dashboard) yakalardı (stale) → her swipe dashboard'dan hesaplanıp YANLIŞ taba gidiyordu.
  // Güncel değerleri ref'lerden okuyoruz + tek-swipe-tek-geçiş debounce.
  const desktopRef = useRef(desktop); desktopRef.current = desktop;
  const activeRouteRef = useRef(activeRoute); activeRouteRef.current = activeRoute;
  // Swipe, ALT BARDAKİ GÖRÜNÜR sekmeleri (primaryItems) gezsin — eskiden tüm navItems'i
  // indeksliyordu, böylece kaydırma alt barda karşılığı olmayan "Daha Fazla" ekranlarına gidip
  // yanan-sekme ile uyumsuz kalıyordu.
  const primaryItemsRef = useRef(primaryItems); primaryItemsRef.current = primaryItems;
  const onRouteChangeRef = useRef(onRouteChange); onRouteChangeRef.current = onRouteChange;
  const lastNavRef = useRef(0);

  useBackKey(activeRoute, varsayilanRota(userMode), onRouteChange); // UX-100 (Android) + BG99 (telefon tarayıcısı): geri tuşu

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      // Yalnız NET yatay hareketi yakala: |dx| baskın (dikeyin ~1.8 katı) + eşik. Diyagonal/dikey
      // kaydırma ve dokunmalar dokunulmadan geçer → dikey scroll ve kart-tıklamaları bloklanmaz.
      onMoveShouldSetPanResponder: (_evt, g) => {
        if (desktopRef.current) return false;
        return Math.abs(g.dx) > 28 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8;
      },
      // Yatay swipe'ı sahiplenince başka bir bileşen (iç ScrollView vb.) ortadan ÇALMASIN.
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_evt, g) => {
        if (desktopRef.current) return;
        const horizontal = Math.abs(g.dx) > Math.abs(g.dy) * 1.5;
        // Uzun sürükleme (>=64px) VEYA hızlı flick (>=32px + hız) sekme değiştirir; küçük/dikey oynama yok sayılır.
        const strong = Math.abs(g.dx) >= 64 || (Math.abs(g.dx) >= 32 && Math.abs(g.vx) >= 0.35);
        if (!horizontal || !strong) return;
        const now = Date.now();
        if (now - lastNavRef.current < 500) return; // tek swipe = tek geçiş (çift-atlama önle)
        const items = primaryItemsRef.current;
        const idx = items.findIndex((i) => i.key === activeRouteRef.current);
        if (idx === -1) return; // aktif ekran alt barda değil (Daha Fazla içinden) → swipe-gezinme yok
        const dir = g.dx < 0 ? 1 : -1; // sola çek → sonraki tab, sağa çek → önceki tab
        const next = idx + dir;
        if (next >= 0 && next < items.length) {
          lastNavRef.current = now;
          onRouteChangeRef.current(items[next].key);
        }
      },
      onPanResponderTerminate: () => { /* iptal → sessizce bırak (yanlış geçiş yok) */ },
    })
  ).current;

  /** "Daha fazla" sayfası alttan açılır: içindeki ACİL DURDUR'un yeri (son satır altında kalmasın). */
  const [menuDurdurmaYeri, setMenuDurdurmaYeri] = useState(0);
  // BG4: web'de kabuğun yüzen çubuğu açık pencerelerin de ÜSTÜNDE durur (alt menünün üstünde, yeri değişmez) → "Daha fazla" sayfası ona yer ayırır.
  const [floatingBarHeight, setFloatingBarHeight] = useState(0);
  const sheetStopSpace = Platform.OS !== "web" ? menuDurdurmaYeri : floatingBarHeight > 0 ? altOrtu + spacing.md + floatingBarHeight : 0;
  // Web'de açılan pencere ekranın KENDİ düğmesini örter → o sırada yüzen çubuk gizlenmez (telefon uygulamasında pencere kendi çubuğunu çizer).
  // DA-51: yan çevrilmiş telefonda çubuk seans kartının "GEÇEN" süresini örtüyordu → çubuk çizilirken içerik alanı onun üstünde biter (yeri aynı).
  const landscapeStopSpace = rail && responsive.isShort && floatingBarHeight > 0 ? insets.bottom + spacing.md + floatingBarHeight + spacing.xs : 0;
  const coveredByMenu = Platform.OS === "web" && (showMore || profileMenuOpen || showNotifications);
  const hekimCipi = <OperatorSwitcher onBaskaHesap={() => setHesapMenusuAcik(true)} kip={userMode} dar={responsive.isCompact} />;
  // SHP-13 a / h (sahip 21-12): tek kullanıcılı kurulumda çip YALNIZ e-postayı gösterir (29 px rozet, başlığı kesiyordu) → başlıkta değil,
  // profil menüsünde. Aktif operatör / çok kullanıcılı / kimlik DB arızası → başlıkta KALIR (kayıt kimin adına — Y103).
  const op = useOperatorOptional();
  const operatorBaslikta = !!op && (op.active != null || op.multiUser || op.kimlikDbOkunamiyor);
  const dar = responsive.isCompact;
  // Y578 (sahip 22-12, Y576'yı düzeltir): yalnız-e-posta çipi (tek kullanıcılı kurulum) GENİŞ ekranda (masaüstü / tablet) başlıkta KALIR —
  // hekim penceresi 1 dokunuş (Y556). Profil menüsüne yalnız TELEFON genişliğinde iner (dar ekran ya da yan telefon — SHP-13 a başlık kesilmesi).
  // Tek yer: çip ya başlıkta ya profil menüsünde (ikisinde birden değil). Kapı: AppShell.SHP13a.baslikTam.test.tsx (Y578 bloğu).
  const cipBaslikta = operatorBaslikta || !(dar || responsive.isLandscapePhone);
  // UX-066 / UX-096 (Y562 karar 7): cihazın kendi ekranında kurtarma bandı içeriğin ÜSTÜNDE (yalnız Ana Ekran + Ayarlar); telefon / LAN
  // ekranında İÇERİKTE tek satır — kaydırmayla gider, HER profilde (INC-A-3 · Y562 karar 7 a), klavye açıkken gizli (UX-097). Tek örnek: yer buna göre seçilir.
  const kurtarmaYerel = backendBuMakinede();

  // SHP-23 §1 şart 5: "?" — dar ekranda başlığın sağında (alttaki düğme satırı dolu), genişte sağ blokta.
  const soruDugmesi = <TanitimDugmesi rota={activeRoute} onListe={() => setTanitimlarAcik(true)} />;

  // Başlığın sağ bloğu (jeton · profil · ayar · bağlantı · zil): geniş ekranda başlıkla aynı satırda, darda alttaki satırda (SHP-13 a).
  const sagBlok = (
      <View style={[styles.headerRight, responsive.isCompact && styles.headerRightDar]} testID="kabuk-baslik-sag">
        {/* AKTİF OPERATÖR (2026-08-08): tek makineyi 3-4 veteriner paylaşıyor. Kayıtlara kimin
            yazıldığı ÜST BARDA sürekli görünür olmalı — yanlış kimlikle çalışmak, kaydı
            yanlış hekime atfeder (KVKK + klinik sorumluluk). Dokununca PIN ile hızlı geçiş. */}
        {/* SG.G7: "Başka hesapla giriş yap" MEVCUT çıkış akışını (teardown korumalı) çağırır; profil yalnız metin içindir. */}
        {/* CH1 · Y151: "E-posta hesapları" bağlantısı hesap menüsünü açar (geçiş / ekleme / hesap başına çıkış). */}
        {!dar && cipBaslikta && hekimCipi}
        {/* KALAN JETON (sahip isteği 2026-09-13): kullanıcı hakkının bittiğini, analiz
            reddedilene kadar göremiyordu. ⚠️ Ücretlendirme KAPALIYKEN hiçbir şey çizmez
            (karar backend'den gelir — arayüz "0" tahmin ETMEZ). Dar telefonda yalnız sayı. */}
        <JetonRozeti kompakt={responsive.isCompact} />
        {!dar && soruDugmesi}
        {userMode && (
          <Pressable style={styles.profileChip} onPress={() => setProfileMenuOpen(true)} accessibilityRole="button" accessibilityLabel={t("kabuk.profil.degistirEtiketi")}>
            <ProfileIcon size={16} color={colors.primary} />
            {desktop && <Text style={styles.profileChipText}>{profileMeta?.short}</Text>}
            <ChevronDown size={14} color={colors.textMuted} />
          </Pressable>
        )}
        {/* UX-109: ev sahibinde Ayarlar alt menüde → başlıktaki aynı işi yapan dişli kalkar. Klinik profillerde Ayarlar "Daha Fazla"da, dişli KALIR (tek dokunuş). */}
        {!desktop && !evSahibi && (
          // a11y: ikon-only düğmede rol/etiket yoktu ve dokunma hedefi ~30pt idi (min 44pt).
          <IconButton label={t("kabuk.menu.ayarlar")} onPress={() => onRouteChange("settings")}>
            <Settings size={22} color={colors.textMuted} />
          </IconButton>
        )}
        {/* [S3 adım 3] 10 px'lik nokta tek başına dokunma hedefiydi; artık 44 px kutuda ortalı.
            Çevrimdışı metni yanında kalabilsin diye kutu YATAYDA esner (flexShrink korunur). */}
        <IconButton label={t("kabuk.baglanti.yenile")} onPress={reconnect} style={styles.wsContainer}>
          {/* [kabuk-3] Dar telefonda bu metin sağ bloğu ~65 px büyütüp sayfa BAŞLIĞINI
              yutuyordu; kompaktta kırmızı gösterge tek başına yeterli (dokunulunca yeniden bağlanır). */}
          {connectionQuality === "offline" && !responsive.isCompact && (
            <Text style={[styles.wsTextOff, styles.wsTextOffline]} numberOfLines={1}>
              {t("kabuk.baglanti.cevrimdisi")}
            </Text>
          )}
          <View style={[
            styles.wsIndicator,
            connectionQuality === "offline" && styles.wsIndicatorOff,
          ]} />
        </IconButton>
        <IconButton label={t("kabuk.bildirim.baslik")} onPress={() => setShowNotifications(true)} style={styles.notifBadgeWrap}>
          <Bell size={16} color={colors.textMuted} />
          {unreadCount > 0 && (
            <View style={styles.notifBadge}>
              <Text style={styles.notifBadgeText} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </Text>
            </View>
          )}
        </IconButton>
      </View>
  );

  return (
    // [S5] Yatay çentik/kamera kesiği: insets.left/right hiç okunmuyordu.
    <View style={[styles.root, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <AuroraBackground intensity={0.4} />
      {desktop ? (
        <View style={[styles.sidebar, rail && styles.sidebarRail, sikMenu && styles.sidebarSik, { width: responsive.sidebarWidth }]} testID="kabuk-kenar-cubugu">
          <View style={[styles.brand, rail && styles.brandRail]}>
            {/* Marka ikonu = UYGULAMA İKONU. Önceden jenerik bir `Gauge` (gösterge) ikonu
                gradyan kutu içinde duruyordu; giriş ekranı, masaüstü kısayolu, APK ve tarayıcı
                sekmesi hep gerçek ikonu gösterirken yalnız burası farklıydı. Tek görsel kimlik. */}
            <Image source={APP_ICON} style={styles.brandLogoImg} resizeMode="contain" />
            {!rail && (
              <View>
                <Text style={styles.brandTitle}>PEMF Vet</Text>
              </View>
            )}
          </View>
          <ScrollView style={styles.navScroll} contentContainerStyle={[styles.navList, sikMenu && styles.navListSik]} showsVerticalScrollIndicator={false} testID="kabuk-menu-listesi">
            {anaOgeler.map((item) => (
              <NavButton
                key={item.key}
                label={item.label}
                // UX-108: rayda simge + KISA ad (alt menünün kısa adı); tam kenar çubuğunda tam ad. Sesli okuma her zaman tam ad.
                text={rail ? KISA_ETIKET[item.key] ?? item.label : undefined}
                icon={item.icon}
                active={activeRoute === item.key}
                compact={false}
                rail={rail}
                onPress={() => onRouteChange(item.key)}
                testID={`menu-${item.key}`}
              />
            ))}
            {/* UX-072: seyrek ekranlar "Daha fazla ▸" altında (açılır; etkin ekran içindeyse açık). Ev sahibinde kalan yok → çizilmez. */}
            {dahaOgeler.length > 0 ? (
              <NavButton
                label={t("kabuk.menu.dahaFazlaEtiketi")}
                text={t("kabuk.menu.dahaFazla")}
                icon={MoreHorizontal}
                active={false}
                acik={dahaGorunur}
                compact={false}
                rail={rail}
                onPress={() => setDahaAcik(!dahaGorunur)}
                testID="menu-daha-fazla"
              />
            ) : null}
            {dahaGorunur && dahaOgeler.map((item) => (
              <NavButton
                key={item.key}
                label={item.label}
                text={rail ? KISA_ETIKET[item.key] ?? item.label : undefined}
                icon={item.icon}
                active={activeRoute === item.key}
                compact={false}
                rail={rail}
                girinti
                onPress={() => onRouteChange(item.key)}
                testID={`menu-${item.key}`}
              />
            ))}
            {/* Ayarlar'dan SONRA: Çıkış Yap. Yıkıcı stille ayrıldı (yanlış tıklama riski). */}
            <NavButton
              label={LOGOUT_ITEM.label}
              icon={LOGOUT_ITEM.icon}
              active={false}
              compact={false}
              rail={rail}
              danger
              onPress={handleLogout}
              testID="menu-cikis"
            />
          </ScrollView>
          {/* INC-A-7: çubuk `bottom = güvenli alan + boşluk`ta durur → yer = yükseklik + alt güvenli alan (yerel tablette "Çıkış Yap"a binmez). */}
          {menuAltiCubuk && acilDurdurYeri > 0 ? <View style={{ height: acilDurdurYeri + insets.bottom }} testID="kabuk-acil-durdur-yeri" /> : null}
        </View>
      ) : null}

      {/* [S4] KAV `main`in YERİNE geçer (root'un doğrudan çocuğu) → frame alt kenarı pencere
          altıdır; keyboardVerticalOffset yalnız tanıtımın üst bandı kadardır (DA-37 — bant kabuğu aşağı iter). [S2] Swipe-gezinme yalnız NATIVE'de bağlanır:
          web'de fare sürüklemesi (metin seçimi) sekme değiştiriyordu. */}
      <KeyboardAvoidingView
        style={styles.main}
        behavior={KAV_BEHAVIOR_PENCERE}
        keyboardVerticalOffset={tanitimBandi}
        enabled={responsive.isNative}
        {...(!desktop && responsive.isNative ? panResponder.panHandlers : {})}
      >
        {/* TE-14 (g) · HU-242.2 (c) (tezgâh 15-12, telefon Chrome): dar ekranda sağ blok (hekim çipi + 4 düğme ≈ 395 px) küçülmüyordu → sayfa
            426 px oluyor, web arayüzü yatay kayıyor, başlık 0 px'e düşüyor, "Bağlantıyı yenile" ve zil ekran dışında kalıyordu. Darda hekim
            çipi başlığın ALTINA iner (alt başlığın yerine; ad "…" ile kısalır, her zaman görünür), sağ blok sıkışır. */}
        {/* SHP-13 a / SHP-14 a / SHP-20: dar ekranda başlık KENDİ SATIRINDA tam genişlikte (iki satıra iner, kesilmez); düğmeler ve
            (varsa) hekim çipi alttaki satırda. Geniş ekranda düzen AYNEN (tek satır: başlık + sağ blok). */}
        <View style={[styles.header, responsive.isShort && styles.headerShort, dar && styles.headerDar]} testID="kabuk-baslik">
          <View style={styles.headerSatir} testID="kabuk-baslik-satir">
            <View style={[styles.headerLeft, !dar && styles.headerLeftGenis]} testID="kabuk-baslik-sol">
              {/* SHP-13 a (SESSİZ ölçü 22-12): başlık hiçbir boyutta kesilmez — tablette (768, ray) "Yapay zekâ ile ön değerlendirme"
                  397 / 416 px kesikti; en çok iki satır. */}
              <Text style={styles.title} numberOfLines={2}>{title}</Text>
              {/* [S5] Yatay telefonda (360-430 px) iki satırlık alt başlık dikey alanın ~%15'ini
                  yiyordu; kısa ekranda gizlenir (bilgi başlıkta ve ekranda zaten var). */}
              {!responsive.isShort && !dar && <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>}
            </View>
            {!dar && sagBlok}
            {dar && cipBaslikta && soruDugmesi}
          </View>
          {dar && (
            <View style={styles.headerAltSatir}>
              {/* DA-38: tek kullanıcılı kurulumda bu yer boştu; "?" burada durunca telefonda başlık tek satırda kalır. */}
              <View style={[styles.headerAltSol, !cipBaslikta && styles.headerAltSoru]}>{cipBaslikta ? hekimCipi : soruDugmesi}</View>
              {sagBlok}
            </View>
          )}
        </View>

        {/* Profil hızlı-geçiş menüsü — üst-bar çipinden açılır + Çıkış. (Eski "araştırma yalnız
            .edu'da" notu kaldırıldı: .edu gating KAPALI, gerçek kısıt `installedModes()`.) */}
        <Modal visible={profileMenuOpen} transparent animationType="fade" onRequestClose={() => setProfileMenuOpen(false)}>
          <Pressable style={styles.profileMenuBackdrop} onPress={() => setProfileMenuOpen(false)}>
            <BlurView intensity={18} tint="dark" style={StyleSheet.absoluteFill} />
            {/* Kart, backdrop Pressable'ının ÇOCUĞU: düz `View` dokunuşu YUTMADIĞINDAN kart içindeki
                boşluğa (başlık, ayraç, satır aralıkları) dokunmak menüyü kapatıyordu. Bildirim
                sayfasında doğru desen (`onPress={() => {}}` ile Pressable) zaten kullanılıyordu. */}
            {/* SHP-14 h: kart ekran − 2 kenar boşluğunu AŞMAZ (uzun e-posta kartı genişletip sol kenarı ekran dışına itiyordu); satır "…" ile kısalır. */}
            <Pressable
              onPress={() => {}}
              style={[styles.profileMenuCard, { marginTop: insets.top + rs(52), maxWidth: responsive.width - 2 * spacing.md }]}
              testID="profil-menu-kart"
            >
              <Text style={styles.profileMenuTitle}>{t("kabuk.profil.degistir")}</Text>
              {/* Açık-erişim (bilinçli): entitlement gating kapalı. ANCAK `installedModes()`
                  filtresi WelcomeScreen'de vardı, BURADA YOKTU → yalnız "Ev Sahibi" profili kurulu
                  bir masaüstü client'ta kullanıcı buradan "Veteriner"e geçip manuel bobin kontrolüne
                  ulaşabiliyordu (modelleri/dosyaları kurulu olmayan bir profil). İki yer artık aynı
                  kaynağı kullanır. */}
              {PROFILE_LIST.filter((p) => !installed || installed.has(p.mode)).map((p) => {
                const Icon = p.icon;
                const active = userMode === p.mode;
                return (
                  <Pressable
                    key={p.mode}
                    onPress={() => void profilSec(p.mode)}
                    style={[styles.profileMenuRow, active && styles.profileMenuRowActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Icon size={18} color={active ? colors.primary : colors.textMuted} />
                    <Text style={[styles.profileMenuLabel, active && styles.profileMenuLabelActive]}>{p.label}</Text>
                    {active ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
              <View style={styles.profileMenuDivider} />
              {/* CH1 · Y151: e-posta HESAPLARI (profil ≠ hesap ≠ hekim). Etkin e-posta + açık hesap sayısı; dokununca hesap menüsü. */}
              <Pressable
                onPress={() => { setProfileMenuOpen(false); setHesapMenusuAcik(true); }}
                style={[styles.profileMenuRow, { minHeight: touch.min }]}
                accessibilityRole="button"
                accessibilityLabel={t("kabuk.profil.epostaHesaplari")}
                testID="profil-menu-hesaplar"
              >
                <Mail size={18} color={colors.textMuted} />
                <Text style={styles.profileMenuLabel} numberOfLines={1}>
                  {`${t("kabuk.profil.epostaHesaplari")}${session?.email ? ` · ${session.email}` : ""}${hesapSayisi > 1 ? ` (+${hesapSayisi - 1})` : ""}`}
                </Text>
              </Pressable>
              {/* SHP-23 (INC-A-58 (2)): bütün tanıtım bölümleri. Gerçek cihaz sürerken / kilitliyken açılmaz — nedeni satırın altında. */}
              {ogretici && ogretici.bolumler.length > 0 && !ogretici.durum.bolum ? (
                <Pressable
                  onPress={() => { setProfileMenuOpen(false); setTanitimlarAcik(true); }}
                  disabled={!!tanitimEngeli}
                  style={[styles.profileMenuRow, { minHeight: touch.min }, !!tanitimEngeli && styles.profileMenuSoluk]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !!tanitimEngeli }}
                  testID="profil-menu-tanitimlar"
                >
                  <CircleHelp size={18} color={colors.textMuted} />
                  <Text style={styles.profileMenuLabel}>
                    {tanitimEngeli ? `${t("ogretici.liste.baslik")} · ${tanitimEngeli}` : t("ogretici.liste.baslik")}
                  </Text>
                </Pressable>
              ) : null}
              {/* SHP-13 a: başlıkta çizilmeyen hekim çipi (tek kullanıcılı kurulum) burada — hekim penceresi / operatör kaydı yolu kaybolmaz. */}
              {!cipBaslikta && (
                <View style={styles.profileMenuOperator}>
                  <OperatorSwitcher
                    onBaskaHesap={() => { setProfileMenuOpen(false); setHesapMenusuAcik(true); }}
                    kip={userMode}
                    dar
                  />
                </View>
              )}
              <View style={styles.profileMenuDivider} />
              {/* HASTA GÜVENLİĞİ: çıkış kabuğu (ve tüm ACİL DURDUR erişimini) söker → seans
                  sürerken önce onay al + bobinleri durdur. Ayrıca satırı profil satırlarından
                  görsel olarak AYIR: eskiden aynı stille dizildiği için yanlış dokunuş çok kolaydı. */}
              <Pressable
                onPress={handleLogout}
                style={[styles.profileMenuRow, styles.profileMenuDanger]}
                accessibilityRole="button"
                accessibilityLabel={hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.etiket")}
              >
                <LogOut size={18} color={colors.danger} />
                <Text style={[styles.profileMenuLabel, { color: colors.danger }]}>
                  {hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.baslik")}
                </Text>
              </Pressable>
            </Pressable>
          </Pressable>
          <ModalEmergencyStop />
        </Modal>

        <TanitimlarPenceresi acik={tanitimlarAcik} onKapat={() => setTanitimlarAcik(false)} />
        {/* CH1 · Y151: e-posta hesapları menüsü ("Tüm hesaplardan çık" = mevcut teardown korumalı çıkış). */}
        <HesapMenusu visible={hesapMenusuAcik} onClose={() => setHesapMenusuAcik(false)} onTumundenCik={handleLogout} kip={userMode} />

        {/* ⚠️ 2026-08-13 — İKİNCİ TUR. İlk denemede şerit "daha önce eşleşilmiş mi" diye
            `getStoredDeviceId()`e bakıyordu ve eşleşme yoksa rehberi açıyordu. YANLIŞ SİNYALDİ:
            `checkHealth` HER başarılı bağlantıda kimliği saklıyor (discovery.ts) — yani aynı
            ağda bir kez bağlanmış HERKESTE kayıtlı kimlik var. Sonuç: sahada rehber hiç
            açılmadı, kullanıcı yine eski "yeniden bağlan" metnini gördü (kullanıcı bildirimi).

            Doğrusu: çevrimdışıyken TEK ve HER ZAMAN eylemli bir kapı. Rehber içinde İKİ yol da
            var — "yeniden dene" (aynı ağda geçici kopma) ve kod girişi (farklı ağ). Hangi
            durumda olduğunu TAHMİN ETMEYE çalışmıyoruz; kullanıcıya ikisini de veriyoruz. */}
        {eslesmemis && (
          <Pressable
            onPress={() => setRehberAcik(true)}
            style={[styles.connBanner, styles.connBannerOffline, { minHeight: touch.min }]}
            testID="eslesme-banner"
            accessibilityRole="button"
            accessibilityLabel={t("kabuk.baglanti.eslesmemis")}
          >
            <Text style={styles.connBannerText}>{t("kabuk.baglanti.eslesmemis")}</Text>
          </Pressable>
        )}
        {connectionQuality === "offline" && !eslesmemis && (
          <Pressable
            onPress={() => setRehberAcik(true)}
            style={[styles.connBanner, pcKapandi ? styles.connBannerNotr : styles.connBannerOffline]}
            testID="conn-banner"
            accessibilityRole="button"
            accessibilityLabel={t("kabuk.baglanti.secenekleriAc")}
          >
            <Text style={pcKapandi ? styles.connBannerNotrText : styles.connBannerText}>
              {pcKapandi ? t("guvenlik.mandal.pcKapandi") : t("kabuk.baglanti.gercekDegil")}
            </Text>
          </Pressable>
        )}
        <DevicePairingGuide
          visible={rehberAcik}
          onClose={() => { setRehberAcik(false); setChangingDevice(false); }}
          neden={eslesmemis ? "eslesmemis" : changingDevice ? "change" : undefined}
        />

        {/* D1.37: kayıt DB'si açılamadıysa (göç bekliyor / bozuk) seanstan ÖNCE söyle — 503'ü hasta masadayken
            öğrenmek yerine. Hiçbir şeyi kapılamaz; ACİL DURDUR çalışır. */}
        <KayitDbBandi />
        {/* ODD B-6: seans / sürüş varken MLX alan sensörü düştüyse her ekranda görünür (zil listesine sessizce düşüyordu). */}
        <AlanSensoruBandi />
        {/* TD1 (K1 / K2): cihaz kartının yazılımı uyumsuz / doğrulanamadı — her ekranda, kalıcı; hiçbir şeyi kapılamaz. */}
        <StmUyumBandi />
        {/* D1.81 · Y4: acil durdurma MANDALLIYKEN her ekranda neden + "Sıfırla" (sıfırlama BAŞLATMAZ). */}
        <EstopMandalBandi />
        <UpdateBanner />
        {/* Mobil oto-güncelleme (2026-08-08): Android'de yeni APK varsa tek dokunuşla
            indirip kurar — kullanıcı siteden tekrar indirmez. Seans sürerken gizlenir. */}
        <MobileUpdateBanner />
        {/* ⚠️ FELAKET KURTARMA (2026-08-09 denetimi): hasta kayıtları bu makineye bağlı bir
            anahtarla şifreli. Kurtarma kodu makine dışına kopyalanmazsa disk arızasında
            off-site yedekler bile SONSUZA DEK açılamaz. Operatör onaylayana kadar kalıcı. */}
        {kurtarmaYerel && <RecoveryCodeBanner rota={activeRoute} />}
        {/* Y118: veri klasörü AĞ PAYLAŞIMINDA (SQLite orada güvenilir değil) — giderilene kadar, donanım çalışırken gizli. */}
        <VeriKokuAgBandi />
        {/* Sürüm farkı BİLGİSİ (bloklamaz, kapatılabilir, seansta gizli) — sahip kararı 2026-08-22 */}
        <SurumFarkiBanner />

        <ScrollView
          style={{ marginBottom: landscapeStopSpace }}
          contentContainerStyle={[
            styles.content,
            // Kayan ACİL DURDUR butonu içeriğin son satırını örtmesin.
            !desktop
              ? { paddingBottom: (responsive.isShort ? rs(120) : rs(160)) + insets.bottom }
              : { paddingBottom: rs(84) },
          ]}
          keyboardShouldPersistTaps="handled"
          ref={kaydirmaRef}
          // UX-098: kaydırma / içerik boyu / kabuk boyutu değişince "ekranın kendi ACİL DURDUR'u görünür mü" yeniden ölçülür.
          onScroll={gorunurAlanDegisti}
          scrollEventThrottle={100}
          // INC-G1-4: Android yerelde kısılan SON kaydırma olayı sonradan gönderilmez → savrulma / sürükleme bitişinde de yeniden ölç.
          onMomentumScrollEnd={gorunurAlanDegisti}
          onScrollEndDrag={gorunurAlanDegisti}
          onContentSizeChange={gorunurAlanDegisti}
          // [S2] Gerçek içerik genişliği (kap − iki kat iç boşluk) ölçülür ve aşağı taşınır.
          onLayout={(e) => {
            setIcerikGenislik(Math.max(0, Math.round(e.nativeEvent.layout.width) - 2 * spacing.xl));
            gorunurAlanDegisti();
          }}
        >
          {!kurtarmaYerel && (
            <RecoveryCodeBanner rota={activeRoute} klavyeAcik={klavye.acik} />
          )}
          <ShellLayoutProvider value={icerikGenislik}>
            <ScrollToProvider value={scrollTo}><KendiDurdurmaSaglayici>{children}</KendiDurdurmaSaglayici></ScrollToProvider>
          </ShellLayoutProvider>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* HASTA GÜVENLİĞİ: donanım çalışırken HER rotada erişilebilir durdurma. Alt navigasyonun
          üstünde konumlanır (mobil); masaüstünde alt bar yok. */}
      {/* ⚠️ HASTA GÜVENLİĞİ — ofset önceliği: klavye > kısa ekran > varsayılan. Klavye açıkken
          düğme GİZLENMEZ, klavyenin ÜSTÜNE taşınır (sahip kararı 2026-09-04). */}
      {/* SHP-12 a (Y551): masaüstünde sol menünün altında, menü genişliğinde. SHP-13 g: rayda (yan telefon / tablet) rayın SAĞINDAN
          başlar — menü simgelerini örtmez. Telefonda eski yüzen yerleşim. Görünme koşulu / davranış / STOP yolu DEĞİŞMEZ. */}
      <GlobalEmergencyStop
        bottomOffset={altOrtu}
        compact={responsive.isShort}
        // UX-023 (Y562 karar 10) + Y551: menünün altındaki çubuk içeriği örtmez → ekran kendi düğmesini (seans kartı) çizerken de KALIR;
        // yüzen çubuk (telefon / ray) A-51 / UX-098 ile aynen gizlenir. Kapı: AppShell.UX023.karar10.test.tsx.
        gizle={menuAltiCubuk || coveredByMenu ? false : kendiDurdurmasiVar}
        {...(menuAltiCubuk
          ? { sol: insets.left + spacing.md, genislik: responsive.sidebarWidth - 2 * spacing.md, onYukseklik: setAcilDurdurYeri }
          : rail
            ? { sol: insets.left + responsive.sidebarWidth + spacing.md, onYukseklik: setFloatingBarHeight }
            : { onYukseklik: setFloatingBarHeight })}
      />

      {/* [S4] Klavye açıkken alt bar UNMOUNT edilir: edge-to-edge'de zaten klavyenin altında
          kalıyordu, eski Android'de ise klavyenin üstüne binip 64 px çalıyordu. */}
      {!desktop && !(klavye.acik && responsive.isNative) ? (
        <View
          testID="kabuk-alt-menu"
          style={[
            styles.bottomNav,
            responsive.isShort && styles.bottomNavShort,
            {
              paddingBottom: Math.max(insets.bottom, spacing.sm),
              paddingLeft: Math.max(insets.left, spacing.sm),
              paddingRight: Math.max(insets.right, spacing.sm),
            },
          ]}
        >
          {primaryItems.map((item) => (
            <NavButton
              key={item.key}
              label={item.label}
              text={KISA_ETIKET[item.key] ?? item.label}
              icon={item.icon}
              active={activeRoute === item.key}
              compact
              onPress={() => onRouteChange(item.key)}
              testID={`menu-${item.key}`}
            />
          ))}
          {/* UX-109: ev sahibinde "Daha Fazla" yalnız Çıkış açıyordu → kalan rota yoksa çizilmez (çıkış profil menüsünde). */}
          {moreRoutes.length > 0 ? (
            <Pressable
              accessibilityLabel={t("kabuk.menu.dahaFazlaEtiketi")}
              accessibilityRole="button"
              onPress={() => setShowMore(true)}
              style={[styles.bottomItem, moreActive && styles.navItemActive]}
              testID="menu-daha-fazla"
            >
              <MoreHorizontal size={18} color={moreActive ? colors.primary : colors.textMuted} />
              <Text key={fontScaleKey} style={[styles.bottomLabel, moreActive && styles.navLabelActive]} numberOfLines={2}>{t("kabuk.menu.dahaFazla")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {!desktop ? (
        <Modal visible={showMore} transparent animationType="fade" onRequestClose={() => setShowMore(false)}>
          <Pressable style={styles.moreBackdrop} onPress={() => setShowMore(false)}>
            <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
            {/* Aynı sorun: sheet içi boşluğa dokunmak menüyü kapatıyordu. */}
            {/* [S5/kabuk-4] Sheet ScrollView'suz ve maxHeight'sızdı: yatay telefonda (360-430 px)
                üstteki satırlar ekran dışına çıkıyor ve KAYDIRILAMIYORDU → o ekranlara ulaşılamıyordu. */}
            <Pressable
              onPress={() => {}}
              style={[
                styles.moreSheet,
                { maxHeight: Math.round(responsive.height * 0.85), paddingBottom: insets.bottom + spacing.lg + sheetStopSpace },
              ]}
            >
              <Text style={styles.moreTitle}>{t("kabuk.menu.digerEkranlar")}</Text>
              <ScrollView contentContainerStyle={styles.moreList} showsVerticalScrollIndicator={false}>
              {moreEntries.map((entry) => {
                if (entry.kind === "action") {
                  // Çıkış: rota DEĞİL → onRouteChange çağrılmaz, sheet handler içinde kapanır.
                  const Icon = entry.icon;
                  return (
                    <Pressable
                      key={entry.id}
                      onPress={handleLogout}
                      style={[styles.moreRow, styles.profileMenuDanger]}
                      testID="menu-cikis"
                      accessibilityRole="button"
                      accessibilityLabel={t("kabuk.cikis.etiket")}
                    >
                      <Icon size={20} color={colors.danger} />
                      <Text style={[styles.moreRowLabel, { color: colors.danger }]}>{entry.label}</Text>
                    </Pressable>
                  );
                }
                const { item } = entry;
                const Icon = item.icon;
                const active = activeRoute === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => { onRouteChange(item.key); setShowMore(false); }}
                    style={[styles.moreRow, active && styles.navItemActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    aria-current={active ? "page" : undefined}
                    testID={`menu-${item.key}`}
                  >
                    <Icon size={20} color={active ? colors.primary : colors.textMuted} />
                    <Text style={[styles.moreRowLabel, active && styles.navLabelActive]}>{item.label}</Text>
                  </Pressable>
                );
              })}
              </ScrollView>
            </Pressable>
          </Pressable>
          <ModalEmergencyStop onHeight={setMenuDurdurmaYeri} />
        </Modal>
      ) : null}

      <Modal visible={showNotifications} transparent animationType="fade" onRequestClose={() => setShowNotifications(false)}>
        <Pressable style={styles.notifBackdrop} onPress={() => setShowNotifications(false)}>
          <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
          <Pressable style={[styles.notifSheet, { marginTop: insets.top + spacing.xl }]} onPress={() => {}}>
            <NotificationCenter maxVisible={20} />
          </Pressable>
        </Pressable>
        <ModalEmergencyStop />
      </Modal>
    </View>
  );
}

// `item` yerine label+icon alır: rota ögeleri kadar AKSİYON ögesi (Çıkış) de aynı düğmeyle
// çizilebilsin — aksiyonun RouteKey'i yoktur. `danger` yıkıcı ögeyi görsel olarak ayırır.
function NavButton({ label, text, icon: Icon, active, compact, rail, danger, acik, girinti, onPress, testID }: {
  label: string;
  /** SHP-13 KAPI: kalıcı gezinme kimliği (`menu-<rota>`) — ekran taraması ve öğretici menü ADINA bağlanmaz. */
  testID: string;
  /** Ekranda GÖRÜNEN metin (kısaltılmış olabilir); `label` ekran okuyucuya gider. */
  text?: string;
  /** UX-072: açılır grup düğmesi ("Daha fazla") — açık / kapalı ekran okuyucuya `expanded` ile söylenir. */
  acik?: boolean;
  /** UX-072: "Daha fazla" grubunun öğesi — kenar çubuğunda içeri kayık (rayda genişlik yok, aynı). */
  girinti?: boolean;
  icon: LucideIcon; active: boolean; compact: boolean; rail?: boolean; danger?: boolean; onPress: () => void;
}) {
  const tint = danger ? colors.danger : active ? colors.primary : colors.textMuted;
  const fontScaleKey = useFontScaleKey();
  const shown = text ?? label;
  const shrinks = compact === true && Platform.OS !== "web" && !/\s/.test(shown);
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={acik === undefined ? { selected: active } : { selected: active, expanded: acik }}
      aria-current={active ? "page" : undefined}
      onPress={onPress}
      testID={testID}
      style={[
        compact ? styles.bottomItem : rail ? styles.railItem : styles.navItem,
        girinti && !rail && styles.navItemGirinti,
        active && styles.navItemActive,
        danger && (rail ? styles.railItemDanger : styles.navItemDanger),
      ]}
    >
      <Icon size={18} color={tint} />
      {/* UX-108 (yan telefon 824×384: "yazısız 7 simgelik sütun"): rayda da ad yazılır — kısa ad, ortalı, iki satıra iner (kesilmez). */}
      <Text
        key={fontScaleKey}
        style={[
          compact ? styles.bottomLabel : rail ? styles.railLabel : styles.navLabel,
          active && styles.navLabelActive,
          danger && { color: colors.danger },
        ]}
        // SHP-13 e + SHP-20: ad iki satıra iner, kesilmez ("Daha Fa…", büyük yazıda "Ana Ekra…"); BG72: kenar çubuğunda da ("Experiment (AI …").
        // DA-50: büyük yazıda tek sözcük ortadan bölünüyordu ("Hayvanları / m") → alt menüde tek satırda kalır, sığana dek küçülür.
        numberOfLines={shrinks ? 1 : 2}
        adjustsFontSizeToFit={shrinks}
        minimumFontScale={0.7}
      >
        {shown}
      </Text>
    </Pressable>
  );
}

/** Geniş düzende sayfa başlığı bloğunun en az genişliği: en uzun başlık ("Yapay zekâ ile ön değerlendirme", rf(24) kalın) iki satıra sığar. */
const BASLIK_EN_AZ = 280;

const styles = StyleSheet.create({
  root: {
    backgroundColor: colors.bg,
    flex: 1,
    flexDirection: "row"
  },
  sidebar: {
    backgroundColor: colors.bgAlt,
    borderRightColor: colors.border,
    borderRightWidth: 1,
    gap: spacing.xl,
    padding: spacing.xl
    // ⚠️ `width` BURADA DEĞİL: kabuk türüne göre inline verilir (theme/layout.ts tek kaynak).
    // Eski `rs(248)` PC'de 322 px'e çıkıp içeriği daraltıyordu (ekranA-3 / ekranC-1 kökeni).
  },
  // UX-108: ray iç boşluğu daraldı (72 px şeritte ada 64 px kalır); öğe şeridin genişliğini doldurur, ad simgenin altında.
  sidebarSik: { paddingVertical: spacing.md, gap: spacing.md },
  navListSik: { gap: spacing.xs },
  sidebarRail: { paddingHorizontal: spacing.xs, alignItems: "center", gap: spacing.md },
  railItem: {
    alignItems: "center",
    alignSelf: "stretch",
    justifyContent: "center",
    borderRadius: radius.md,
    minWidth: touch.min,
    minHeight: touch.min,
    paddingVertical: spacing.xs,
    gap: 2,
  },
  railLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700", textAlign: "center" },
  railItemDanger: {
    backgroundColor: colors.danger + "14",
    borderWidth: 1,
    borderColor: colors.danger + "44",
    marginTop: spacing.sm,
  },
  brandRail: { justifyContent: "center" },
  headerShort: { paddingVertical: spacing.sm },
  bottomNavShort: { paddingTop: 0 },
  moreList: { gap: spacing.xs },
  brand: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.md
  },
  brandTitle: {
    color: colors.text,
    fontSize: rf(18),
    fontWeight: "800"
  },
  brandSub: {
    color: colors.textMuted,
    fontSize: typography.small
  },
  navScroll: { flex: 1 },
  navList: {
    gap: spacing.sm
  },
  navItem: {
    alignItems: "center",
    borderRadius: radius.md,
    flexDirection: "row",
    gap: spacing.md,
    minHeight: touch.min,
    paddingHorizontal: spacing.md
  },
  navItemActive: {
    backgroundColor: colors.primarySoft
  },
  // UX-072: "Daha fazla" altındaki öğeler içeri kayık (grubun parçası olduğu görünsün); dokunma hedefi navItem'la AYNI.
  navItemGirinti: { marginLeft: spacing.lg },
  // Kenar çubuğundaki Çıkış: profil menüsündeki `profileMenuDanger` ile AYNI görsel dil →
  // yıkıcı öge, rota ögelerinden bakışta ayrılır (Ayarlar'ın hemen altında yanlış tıklama riski).
  navItemDanger: {
    backgroundColor: colors.danger + "14",
    borderWidth: 1,
    borderColor: colors.danger + "44",
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
  },
  // Image (ImageStyle) — brandLogo bir ViewStyle'dir (elevation gölgeleri Image'da geçersiz).
  brandLogoImg: {
    width: rs(40),
    height: rs(40),
    borderRadius: rs(12),
  },
  brandLogo: {
    width: rs(40),
    height: rs(40),
    borderRadius: rs(12),
    alignItems: "center",
    justifyContent: "center",
    ...elevation("glowPrimary"),
  },
  navLabel: {
    flexShrink: 1, // BG72: uzun ad çubuğa sığmayınca alt satıra iner
    color: colors.textMuted,
    fontSize: typography.body,
    fontWeight: "700"
  },
  navLabelActive: {
    color: colors.primary
  },
  main: {
    flex: 1
  },
  header: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    gap: spacing.xs,
  },
  // G5b-1a gerçek ekran (23-12): geniş düzende satır SARAR — Y578 çipi tablette (768) sağ bloğu büyütünce başlığa ~200 px kalıyor, "Yapay zekâ
  // ile ön değerlendirme" üç satır isteyip kesiliyordu (SHP-13 a). Başlık bloğu en az BASLIK_EN_AZ px; yer yetmezse sağ blok alt satıra iner.
  headerSatir: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", rowGap: spacing.sm },
  // SHP-13 a: dar ekranda düğme satırı — solda (varsa) hekim çipi, sağda düğmeler.
  headerAltSatir: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.xs },
  headerAltSol: { flex: 1, minWidth: 0 },
  headerAltSoru: { alignItems: "flex-start" },
  profileMenuOperator: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  headerLeft: { flex: 1, minWidth: 0, marginRight: spacing.sm },
  // Dar ekranda VERİLMEZ (320 px telefonda yatay taşardı; orada sağ blok zaten alt satırda — SHP-13 a).
  headerLeftGenis: { minWidth: BASLIK_EN_AZ },
  // marginLeft "auto": alt satıra inince de sağa yaslı (aynı satırda space-between zaten sağda).
  headerRight: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: spacing.md, marginLeft: "auto" },
  // TE-14 (g): dar ekran — kenar boşluğu ve düğme aralığı küçülür (dokunma hedefleri 44 px AYNEN)
  headerDar: { paddingHorizontal: spacing.md },
  headerRightDar: { gap: spacing.xs },
  // iconBtn KALDIRILDI: ölçüler IconButton ilkelinden (touch.min, ölçekle AŞAĞI inmez) geliyor.
  profileChip: {
    flexDirection: "row", alignItems: "center", gap: rs(5),
    // [S3 adım 8] 320 px'te yükseklik 28 px'e düşüyordu; taban ölçekle küçülmeyen touch.min.
    minHeight: touch.min,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.sm,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgAlt,
  },
  profileChipText: { color: colors.text, fontSize: typography.small, fontWeight: "700" },
  profileMenuBackdrop: { flex: 1, alignItems: "flex-end", paddingRight: spacing.md },
  profileMenuCard: {
    backgroundColor: colors.bgAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    padding: spacing.xs, minWidth: rs(230),
    shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: rs(6) }, elevation: 10,
  },
  profileMenuTitle: {
    color: colors.textMuted, fontSize: typography.caption, fontWeight: "700",
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, letterSpacing: 0.5,
  },
  profileMenuRow: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    paddingVertical: spacing.md, paddingHorizontal: spacing.sm, borderRadius: radius.sm,
  },
  profileMenuRowActive: { backgroundColor: colors.primarySoft },
  profileMenuLabel: { flex: 1, color: colors.textMuted, fontSize: typography.body, fontWeight: "600" },
  profileMenuLabelActive: { color: colors.text, fontWeight: "800" },
  profileMenuSoluk: { opacity: 0.45 },
  profileMenuDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs, marginHorizontal: spacing.sm },
  // Yıkıcı satırı profil satırlarından görsel olarak ayır (yanlış-dokunuş riski).
  profileMenuDanger: { backgroundColor: colors.danger + "14", borderWidth: 1, borderColor: colors.danger + "44", marginTop: spacing.xs },
  wsContainer: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.xs },
  wsTextOff: { flexShrink: 1, color: "#f59e0b", fontSize: typography.small, fontWeight: "700" },
  wsIndicator: {
    width: rs(10), height: rs(10), borderRadius: 5,
    backgroundColor: "#22c55e",
    shadowColor: "#22c55e", shadowOpacity: 0.8, shadowRadius: 4,
  },
  wsIndicatorOff: { backgroundColor: "#ef4444", shadowColor: "#ef4444" },
  wsIndicatorStale: { backgroundColor: "#f59e0b", shadowColor: "#f59e0b" },
  wsTextOffline: { color: "#ef4444" },
  connBanner: {
    backgroundColor: "#3a2e0a",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  connBannerOffline: { backgroundColor: "#3a1a1a" },
  connBannerNotr: { backgroundColor: colors.panel },
  connBannerNotrText: { color: colors.textMuted, fontSize: rf(12), fontWeight: "600", textAlign: "center" },
  connBannerText: { color: "#fcd34d", fontSize: rf(12), fontWeight: "700", textAlign: "center" },
  notifBadgeWrap: { position: "relative", padding: spacing.xs },
  notifBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "flex-end", paddingHorizontal: spacing.lg },
  notifSheet: { width: "100%", maxWidth: rs(420) },
  // [S6/S7-10] 9 px rozet metni okunmuyordu. 11 px'e çıkınca kutu da büyütüldü; genişlik
  // minWidth ile TABAN, içerik ("99+") gerektiğinde kutuyu yatayda büyütür (kırpma yok).
  notifBadge: {
    position: "absolute", top: 0, right: 0,
    backgroundColor: "#ef4444",
    borderRadius: rs(10), minWidth: rs(20), height: rs(20),
    alignItems: "center", justifyContent: "center", paddingHorizontal: 4,
  },
  notifBadgeText: { color: "#fff", fontSize: typography.small, fontWeight: "800" },
  title: {
    color: colors.text,
    fontSize: typography.title,
    fontWeight: "800"
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: typography.body,
    marginTop: spacing.xs
  },
  content: {
    gap: spacing.lg,
    padding: spacing.xl
  },
  bottomNav: {
    backgroundColor: colors.bgAlt,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    bottom: 0,
    flexDirection: "row",
    left: 0,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    position: "absolute",
    right: 0
  },
  // DA-43 (INC-E-40 (3)): eşit yuvada (360 px → 61 px) İngilizce "Experiment" sözcük ortasından bölünüyordu → yuva adının eni kadar, boşluk eşit
  // paylaşılır. Dokunma hedefi tabanı `minWidth`.
  bottomItem: {
    alignItems: "center",
    borderRadius: radius.md,
    flexBasis: "auto",
    flexGrow: 1,
    flexShrink: 1,
    minWidth: touch.min,
    gap: spacing.xs,
    minHeight: rs(56),
    justifyContent: "center",
    paddingHorizontal: spacing.xs
  },
  // [S6 adım 3] 10 px alt bar etiketi 320 px'te ve %125 DPI'da okunmuyordu → 11 px taban.
  bottomLabel: {
    color: colors.textMuted,
    fontSize: typography.small,
    fontWeight: "700",
    textAlign: "center"
  },
  moreBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  moreSheet: {
    backgroundColor: colors.bgAlt,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: spacing.lg,
    gap: spacing.xs,
    borderTopWidth: 1,
    borderColor: colors.border
  },
  moreTitle: { color: colors.text, fontSize: typography.subtitle, fontWeight: "800", marginBottom: spacing.sm },
  moreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    minHeight: rs(48)
  },
  moreRowLabel: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" }
});
