// Author: mertaygn, cglrgrkn
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image, LayoutRectangle, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Activity, ArrowLeft, BarChart3, Bell, Cat, Check, ChevronDown, FlaskConical, GraduationCap, Heart, History, House, LogOut, Mail, Microscope, MoreHorizontal, PawPrint, RefreshCw, ScanSearch, Settings, SlidersHorizontal, Stethoscope, Unplug, Waves, type LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "@/hooks/useResponsive";
import { useBackKey } from "@/hooks/useBackKey";
import { useDesignStyles } from "@/hooks/useDesign";
import { useSignOut } from "@/hooks/useSignOut";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { backendBuMakinede } from "@/services/backendPlace";
import { installedModes } from "@/services/installedProfiles";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { eslesmeDinle, eslesmeGerekliMi, eslesmeRehberiDinle } from "@/services/pairingState";
import type { Design } from "@/theme/design";
import { isPhoneLayout } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { ShellLayoutProvider } from "@/context/ShellLayoutContext";
import { Button } from "@/components/ui/Button";
import { DeviceDot, DeviceStatus, deviceStateText, pressReconnect, useDeviceState } from "@/components/ui/DeviceStatus";
import { IconButton } from "@/components/ui/IconButton";
import { MenuDivider, MenuItem, MenuPopup } from "@/components/ui/MenuPopup";
import { setShellStopSpace, useTopWindow } from "@/components/ui/openWindows";
import { SessionChip } from "@/components/ui/SessionChip";
import { ShellBand } from "@/components/ui/ShellBand";
import { ShellNavButton } from "@/components/ui/ShellNavButton";
import { useNavLabelFit } from "@/hooks/useNavLabelFit";
import { bottomMenuSpace, contentEndSpace, STOP_BAR_CONTENT_GAP, STOP_BAR_GAP, STOP_BAR_MENU_MARGIN } from "@/components/ui/stopBarPlacement";
import { KeyboardRoom } from "@/components/ui/KeyboardRoom";
import { useFocusedFieldScroll } from "@/hooks/useFocusedFieldScroll";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";
import { RouteKey } from "@/types/domain";
import { useUserMode } from "@/context/UserModeContext";
import { useAuth } from "@/context/AuthContext";
import { canAccess, varsayilanRota } from "@/config/access";
import { MODULE_OF_ROUTE } from "@/config/moduleCatalog";
import { useLock } from "@/hooks/useLock";
import { useLiveData } from "@/context/LiveDataContext";
import { NotificationActions } from "@/components/ui/NotificationActions";
import { NotificationCenter } from "@/components/ui/NotificationCenter";
import { useToast } from "@/components/ui/ToastProvider";
import { useAltTostBandi } from "@/components/ui/lowToastBand";
import { HeaderToastAreaContext } from "@/components/ui/headerToastArea";
import { UpdateBanner } from "@/components/ui/UpdateBanner";
import { MobileUpdateBanner } from "@/components/domain/MobileUpdateBanner";
import { VersionGapBanner } from "@/components/domain/VersionGapBanner";
import { RecordDbBand } from "@/components/domain/RecordDbBand";
import { FieldSensorBand } from "@/components/domain/FieldSensorBand";
import { StmCompatBand } from "@/components/domain/StmCompatBand";
import { DataRootNetBand } from "@/components/domain/DataRootNetBand";
import { EstopLatchBand } from "@/components/ui/EstopLatchBand";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { MenuStopBarProvider } from "@/components/ui/MenuStopBar";
import { useKendiDurdurmaKaydi } from "@/components/ui/OwnStopControl";
import { PinnedStopOutlet, PinnedStopProvider } from "@/components/ui/PinnedStop";
import { createCoastingStopTap } from "@/components/ui/coastingStopTap";
import { dugmeAlandaMi, type Olculebilir } from "@/utils/visibleArea";
import { ScrollToProvider, scrollAreaTo, type ScrollArea, type ScrollTo } from "@/context/ScrollToContext";
import { SubPageProvider, type SubPage } from "@/context/SubPageContext";
import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { useOperatorOptional } from "@/context/OperatorContext";
import { AccountMenu } from "@/components/domain/AccountMenu";
import { TokenBadge } from "@/components/ui/TokenBadge";
import { engelMetni } from "@/tutorial/blockText";
import { useOgretici } from "@/tutorial/TutorialContext";
import { TourButton } from "@/tutorial/TourButton";
import { ToursDialog } from "@/tutorial/ToursDialog";
import { TopBandHeightContext } from "@/tutorial/topBandHeight";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

/** Uygulama ikonu — AuthScreen ile AYNI kaynak (assets/icon.png) → tek görsel kimlik. */
const APP_ICON = require("../../../assets/icon.png");

interface NavItem {
  key: RouteKey;
  label: string;
  icon: LucideIcon;
}

/** "Çıkış Yap" bir RouteKey DEĞİL: rota olsaydı alt menüde kaydırarak KAZARA oturum kapatılabilirdi (kaydırma yalnız rotaları gezer). */
/**
 * KAYAN ACİL DURDUR'UN GİZLENMESİ — D1.E02 · A-51 (sahip): YALNIZ ekran GERÇEKTEN kendi durdurma düğmesini çiziyorsa.
 *
 * ⚠️ ROTA ADINA GÖRE GİZLEME KALKTI. Eskiden "control"/"dashboard" rotalarında koşulsuz gizleniyordu (sahip bildirimi
 * 2026-09-12: "zaten bir sürü var" — fazlalık haklıydı). Ama ekran hata kartına düşünce ya da Ana Ekran'ın kendi
 * düğmesi STM kopunca kaybolunca ekranda HİÇ durdurma kontrolü kalmıyordu (ölçüldü, İG-6.2). Artık ekran düğmesinin
 * yanına `<KendiDurdurmaIsareti />` takar; işaret takılı değilse kayan düğme görünür (Ö.4-Y8: durdurma kaybolmaz).
 * Kapı: `AppShell.D1E02.visibleStop.test.tsx` (her rota + hata kartı + STM kopuşu + fazlalık karşıtı).
 */

// Görünürlük profile göre config/access (canAccess) ile filtrelenir; SIRA ve gruplama aşağıdaki MENU_DUZENI'nden (UX-072).
// UX-078 (Y562 karar 8): menü "Teşhis" DEMEZ (uyarı "ön değerlendirmedir, kesin tanı değildir") — "Yapay zekâ"; ev sahibinde "Kedim".
// Üst çubuktaki başlık da bu addır: menüde "Seans"a basan başlıkta da "Seans" görür (tasarım s. 8). Kapı: AppShell.UX078.names.test.tsx.
// UX-072: adlar işi söyler — Kontrol → "Seans" (araştırmada "Deney (AI Pro)"), araştırmada Yapay zekâ → "Analizler", ev sahibinde Hastalar →
// "Hayvanlarım". B4 (G5b-1a): Seans Geçmişi + AI Geçmişi TEK öğe "Geçmiş" (`gecmis`; sekmeleri HistoryScreen / config/access).
const navOgeleri = (t: TFunction, arastirma: boolean, evSahibi: boolean, kayitSimgesi = arastirma ? FlaskConical : PawPrint, aiSimgesi = evSahibi ? Cat : ScanSearch): NavItem[] => [
  { key: "dashboard", label: t("kabuk.menu.anaEkran"), icon: House },
  { key: "control", label: arastirma ? t("kabuk.menu.deney") : t("kabuk.menu.seans"), icon: SlidersHorizontal },
  // ODD K-2: araştırmada menü "Örnekler" (sayfa başlığı zaten "Örnek / Denek Kayıtları").
  { key: "patients", label: evSahibi ? t("kabuk.menu.hayvanlarim") : arastirma ? t("kabuk.menu.ornekler") : t("kabuk.menu.hastalar"), icon: kayitSimgesi },
  { key: "ai", label: evSahibi ? t("kabuk.menu.kedim") : arastirma ? t("kabuk.menu.analizler") : t("kabuk.menu.yapayZeka"), icon: aiSimgesi },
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
 *  - `alt`: telefonun alt menüsü (UX-111 + Y806: Ana Ekran · Seans · Hastalar · Yapay zekâ + başında Geçmiş duran "Daha Fazla" çekmecesi; ev
 *    sahibinde Kedim · Hayvanlarım · Geçmiş · Ayarlar, "Daha Fazla" YOK — UX-109; çıkış profil menüsünde).
 * ERİŞİM burada DEĞİL: düzende olup profilin erişemediği rota çizilmez (`canAccess`), düzende olmayan erişilebilir rota "Daha fazla"ya düşer —
 * yeni bir rota menüden sessizce kaybolmaz. Kapı: AppShell.UX072.menuLayout.test.tsx.
 */
const MENU_DUZENI: Record<"klinik" | "evSahibi", { ana: RouteKey[]; alt: RouteKey[] }> = {
  klinik: {
    ana: ["dashboard", "control", "patients", "ai", "gecmis", "settings"],
    alt: ["dashboard", "control", "patients", "ai"],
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
  { mode: "researcher" as const, label: t("kabuk.mod.arastirma"), short: t("kabuk.mod.arastirmaKisa"), icon: Microscope },
];

const SCROLL_THROTTLE_MS = 100;
/** «Bağlan»a basınca düğmenin beklemede göründüğü süre (yanıt gelirse şerit zaten kalkar). */
export const RETRY_BUSY_MS = 3000;
/** Zil rozeti: yazı en çok bu kadar büyür; bir rakamın eni yazı boyunun katı. */
const BADGE_MAX_ZOOM = 1.1;
const BADGE_CHAR_WIDTH = 0.65;

interface AppShellProps {
  activeRoute: RouteKey;
  onRouteChange: (route: RouteKey) => void;
  children: ReactNode;
}

const NO_DEVICE_VALUES: ReadonlySet<RouteKey> = new Set(["ai", "patients", "gecmis", "settings"]);

export function AppShell({ activeRoute, onRouteChange, children }: AppShellProps) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { userMode, setUserMode } = useUserMode();
  const evSahibi = userMode === "pet_owner";
  const allNavItems = navOgeleri(t, userMode === "researcher", evSahibi);
  const title = allNavItems.find((i) => i.key === activeRoute)?.label ?? "";
  const KISA_ETIKET = kisaEtiketler(t, userMode === "researcher");
  const PROFILE_LIST = profilListesi(t);
  const responsive = useResponsive();
  const navFit = useNavLabelFit();
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tanitimBandi = useContext(TopBandHeightContext);
  const { session, hesaplar } = useAuth();
  // CH1 · Y151: bu cihazda açık e-posta hesapları (etkin dahil). >1 iken "Çıkış Yap" TÜM hesaplardan çıkar → etiket bunu söyler.
  const hesapSayisi = hesaplar?.length ?? (session ? 1 : 0);
  const [hesapMenusuAcik, setHesapMenusuAcik] = useState(false);
  const [operatorOpen, setOperatorOpen] = useState(false);
  const closeOperator = useCallback(() => setOperatorOpen(false), []);
  const { unreadCount, connectionQuality, reconnect, snapshot } = useLiveData();
  const deviceState = useDeviceState();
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
    // dinleyici bir daha tetiklenmez; takılırken var olan sinyal de rehberi BİR KEZ açar. Kapı: AppShell.unpaired.LE1.test.tsx.
    if (eslesmeGerekliMi()) dinleyici(true);
    return birak;
  }, []);
  useEffect(() => eslesmeRehberiDinle((changing) => { setChangingDevice(changing); setRehberAcik(true); }), []); // DA-13: Kontrol'deki "eşleştirilmemiş" satırı da rehberi açar
  // Cihazın kendi ekranında (tarayıcı + yerel sunucu) kod ya da Wi-Fi ile çözülecek bir şey yoktur: «Bağlan» doğrudan yeniden dener.
  const onDeviceScreen = Platform.OS === "web" && backendBuMakinede();
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const id = setTimeout(() => setRetrying(false), RETRY_BUSY_MS);
    return () => clearTimeout(id);
  }, [retrying]);
  const { showToast } = useToast();
  const guardTeardown = useTeardownGuard();
  const signOut = useSignOut();
  // D1.E02 · A-51: içerikteki ekran kendi acil durdurma düğmesini GERÇEKTEN çiziyor mu (işaret takılı mı).
  // UX-098: işaret `hedef` verdiyse (Ana Ekran) yalnız düğme bu kaydırma alanının görünür kısmındayken sayılır; alanın altını örten
  // bant (alt menü / klavye) `altOrtuRef`. Kaydırma, içerik ve boyut değişiminde `gorunurAlanDegisti` yeniden ölçtürür.
  const kaydirmaRef = useRef<ScrollView>(null);
  // DA-52: the open screen asks for one of its parts (Settings section) to be brought to the top.
  const altOrtuRef = useRef(0);
  const scrollTo = useCallback<ScrollTo>((target, options) => {
    const move = () => scrollAreaTo(kaydirmaRef.current as ScrollArea, target, STOP_BAR_GAP);
    if (!options?.ifHidden) return move();
    dugmeAlandaMi(kaydirmaRef.current as unknown as Olculebilir, altOrtuRef.current, target, (visible) => { if (!visible) move(); });
  }, []);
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
  const [coastingTap] = useState(() => (Platform.OS === "android" ? createCoastingStopTap() : null)); // C15: kayan sayfadaki ilk dokunuş
  // Masaüstü client'ın kurduğu profiller (WelcomeScreen ile AYNI kaynak). null → kısıt yok (mobil).
  const installed = installedModes();
  const soleProfile = installed?.size === 1; // Y791: geçilecek başka profil yok → menü yalnız hesap menüsüdür
  // [S2/S5] Kabuk türü artık İÇERİK ve YÜKSEKLİK farkında: bottom (telefon) · rail (ikon şeridi:
  // tablet dikey, yatay telefon, dar PC penceresi) · sidebar (masaüstü). `desktop` adı ve anlamı
  // KORUNUR — alt bar, "Daha Fazla", E-stop ofseti ve içerik dolgusu aynı bayrağa bağlı kalır.
  const { shellKind } = responsive;
  const desktop = shellKind !== "bottom";
  const rail = shellKind === "rail";
  // SHP-12 a + SHP-14 l (Y551): tam kenar çubuğunda ACİL DURDUR çubuğu sol menünün ALTINDA; GES'in bildirdiği yükseklik kadar yer menü
  // listesinin altında ayrılır ("Çıkış Yap" örtülmez; sığmazsa rotalar kaydırılır, "Çıkış Yap" yerinde kalır). Çubuk görünmezken yer 0.
  const menuAltiCubuk = shellKind === "sidebar";
  const [acilDurdurYeri, setAcilDurdurYeri] = useState(0);
  // Y832: çubuk çiziliyken ekranın ortadaki şeridi gerekmez. Yalnız bilgisayar: tablet uygulamasının düzeni değişmez.
  const [menuStopDrawn, setMenuStopDrawn] = useState(false);
  // [S4] Klavye açıkken alt bar gizlenir ve ACİL DURDUR klavyenin ÜSTÜNE taşınır (gizlenmez).
  // Yan çevrik telefonda ve tablette de (ray / kenar çubuğu): pay orada 0 kalıyor, düğme yazarken klavyenin altında duruyordu (GE-5).
  const typing = useKeyboardLift();
  // Kaydırma alanının altını örten bant: telefonda alt menü (kısa ekranda alçak), klavye açıkken klavye; masaüstünde yok. Kayan ACİL
  // DURDUR'un ofseti (`bottomOffset` + güvenli alan) ve UX-098 görünürlük ölçümü (`altOrtuRef`) AYNI kaynağı kullanır.
  const altOrtu = typing.open ? typing.lift : desktop ? 0 : bottomMenuSpace(responsive.isShort);
  // INC-G1-3: ölçü payı alt GÜVENLİ ALANI da sayar (APK kenardan kenara: kök alt dolgu almaz, kaydırma alanı pencerenin altına dek uzanır;
  // alt menü ve kayan çubuk `insets.bottom`ı ekler, 3 tuşlu gezinmede ≈ 48 px) — eksikken menünün / sistem çubuğunun ARKASINDAKİ şerit
  // "görünür" sayılıyor, düğme örtülüyken kayan ACİL DURDUR gizleniyordu. Rayda / tablette sistem gezinme çubuğu da aynı pay.
  const olcuPayi = altOrtu + insets.bottom;
  altOrtuRef.current = olcuPayi;
  useEffect(() => {
    gorunurAlanDegisti(); // tost çıkınca / kalkınca, alt pay (klavye / güvenli alan) değişince yeniden ölç
  }, [tostBandi, olcuPayi, gorunurAlanDegisti]);
  // YENİ-B18: kaydırma alanını bütün ekranlar paylaşır → ekran (profil + rota) değişince sayfa başa döner; aynı ekranda kullanıcının yeri durur.
  // Yerleşim etkisi: açılırken kendi hedefine kaydıran ekranın isteği (`useEffect`) bundan SONRA gelir, ezilmez.
  const screen = `${userMode}:${activeRoute}`;
  const shownScreen = useRef(screen);
  useLayoutEffect(() => {
    if (shownScreen.current === screen) return undefined;
    shownScreen.current = screen;
    (kaydirmaRef.current as ScrollArea)?.scrollTo?.({ y: 0, animated: false });
    // Android'de yer sonradan değişir ve kısılan kaydırma olayı gelmeyebilir (INC-G1-4) → kendi ACİL DURDUR'un görünürlüğü yeni yerden ölçülür.
    const id = setTimeout(gorunurAlanDegisti, SCROLL_THROTTLE_MS + 50);
    return () => clearTimeout(id);
  }, [screen, gorunurAlanDegisti]);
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
  // Y839: kapalı modülün satırı gizlenmez; gri + kilit durur, basınca nedeni söylenir.
  const lockOf = useLock();
  const routeLock = (key: RouteKey) => {
    const module = MODULE_OF_ROUTE[key];
    return module ? lockOf({ module }) : null;
  };
  const [showMore, setShowMore] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  // UX-072: kenar çubuğu / ray = ANA öğeler + açılır "Daha fazla"; etkin ekran "Daha fazla"nın içindeyse grup AÇIK çizilir (nerede olduğu görünsün).
  const menuDuzeni = MENU_DUZENI[evSahibi ? "evSahibi" : "klinik"];
  // Yan çevrik telefonun rayı alçaktır → telefonun alt menüsündeki öğeler, kalanı "Daha Fazla"da (tasarım s. 161).
  const { ana: anaOgeler, kalan: dahaOgeler } = menuyuBol(navItems, rail && responsive.isShort ? menuDuzeni.alt : menuDuzeni.ana);
  const [dahaAcik, setDahaAcik] = useState(false);
  const dahaGorunur = dahaAcik || dahaOgeler.some((i) => i.key === activeRoute);
  // UX-111 / UX-109: alt menü = düzenin `alt` öğeleri (en çok 4) + kalan varsa "Daha Fazla" (5. yer). Ev sahibinde kalan yok → yalnız 4 öğe;
  // çıkış profil menüsünde (başlıktaki profil çipi — iki dokunuş, eskisi gibi).
  const { ana: primaryItems, kalan: moreRoutes } = menuyuBol(navItems, menuDuzeni.alt);
  const moreActive = moreRoutes.some((i) => i.key === activeRoute);

  /** Profil menüsü, kenar çubuğu ve "Daha Fazla" sheet'i AYNI çıkışı kullanır (`useSignOut`: önce durdurma, boştayken onay). */
  const handleLogout = () => {
    // YENİ-A16: menü sorudan ÖNCE kapanır (`profilSec` gibi) — ACİL DURDUR soruyu kaldırınca kilit kutusu menünün perdesi altında kalmasın.
    setProfileMenuOpen(false);
    setShowMore(false);
    return signOut();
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

  const [subPage, setSubPage] = useState<SubPage | null>(null);
  useBackKey(activeRoute, varsayilanRota(userMode), onRouteChange, subPage?.onBack); // UX-100 (Android) + BG99 (telefon tarayıcısı): geri tuşu
  // GK6 YENİ-3: bilgisayarda balonun yeri = ekranın adı ile sağdaki düğmeler arası. Ölçüler sonradan gelir → her değişimde bildirilir.
  const setToastArea = useContext(HeaderToastAreaContext);
  const [titleBox, setTitleBox] = useState<LayoutRectangle | null>(null);
  const [titleText, setTitleText] = useState<LayoutRectangle | null>(null);
  const titleLeft = insets.left + responsive.sidebarWidth + s.header.paddingHorizontal;
  const titleTop = insets.top + tanitimBandi;
  useEffect(() => {
    if (!setToastArea || !desktop || !titleBox || !titleText) return undefined;
    const { x, y, width, height } = titleBox;
    const after = titleText.x + titleText.width + s.titleGap.width;
    setToastArea({ left: titleLeft + x + after, top: titleTop, width: width - after, height: 2 * y + height });
    return () => setToastArea(null);
  }, [setToastArea, desktop, titleBox, titleText, titleLeft, titleTop, s]);

  /** Açık ekranın adına yeniden dokunmak alt sayfasından kendi ana sayfasına döndürür. */
  const openRoute = (key: RouteKey) => (subPage && key === activeRoute ? subPage.onBack() : onRouteChange(key));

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

  // BG4: web'de kabuğun yüzen çubuğu açık pencerelerin de ÜSTÜNDE durur (alt menünün üstünde, yeri değişmez) → pencereler ona yer ayırır.
  const [floatingBarHeight, setFloatingBarHeight] = useState(0);
  const windowStopSpace = Platform.OS === "web" && !menuAltiCubuk && floatingBarHeight > 0 ? altOrtu + STOP_BAR_GAP + floatingBarHeight : 0;
  useEffect(() => {
    setShellStopSpace(windowStopSpace);
    return () => setShellStopSpace(0);
  }, [windowStopSpace]);
  // DA-51: yan çevrilmiş telefonda çubuk seans kartının "GEÇEN" süresini örtüyordu → çubuk çizilirken içerik alanı onun üstünde biter (yeri aynı).
  // Yazarken ayrılmaz: klavyenin üstünde kalan şerit zaten alçak, düğme sağda yüzer.
  const landscapeStopSpace = rail && responsive.isShort && !typing.open && floatingBarHeight > 0 ? insets.bottom + STOP_BAR_GAP + floatingBarHeight + STOP_BAR_CONTENT_GAP : 0;
  const windowOpen = useTopWindow() !== null;
  // Sayfada yazılan kutu çerçevesiyle klavyenin (ve yüzen ACİL DURDUR'un) üstünde kalır; yan çevrik telefonda düğme sağdadır, yer istemez.
  // Pencerede yazarken arkadaki sayfa kaymaz: odaktaki kutu onun değildir (GE-7).
  const { events: fieldEvents } = useFocusedFieldScroll(!windowOpen, !desktop && floatingBarHeight > 0 ? floatingBarHeight + STOP_BAR_GAP : 0, kaydirmaRef);
  // GK6 YENİ-A10: web'de açılan HER pencere (soru, uyarı, menü, kart) ekranın KENDİ düğmesini örter → o sırada yüzen çubuk gizlenmez. Telefon
  // uygulamasında pencere kendi çubuğunu çizer (`ModalEmergencyStop`).
  const coveredByWindow = windowOpen && Platform.OS === "web";
  // SHP-13 a / h (sahip 21-12): tek kullanıcılı kurulumda çip YALNIZ e-postayı gösterir (29 px rozet, başlığı kesiyordu) → başlıkta değil,
  // profil menüsünde. Aktif operatör / çok kullanıcılı / kimlik DB arızası → başlıkta KALIR (kayıt kimin adına — Y103).
  const op = useOperatorOptional();
  const operatorBaslikta = !!op && (op.active != null || op.multiUser || op.kimlikDbOkunamiyor);
  const phone = isPhoneLayout(shellKind, responsive.height);
  // Y578 (sahip 22-12, Y576'yı düzeltir): yalnız-e-posta çipi (tek kullanıcılı kurulum) GENİŞ ekranda (masaüstü / tablet) başlıkta KALIR —
  // hekim penceresi 1 dokunuş (Y556). Profil menüsüne yalnız TELEFON genişliğinde iner (dar ekran ya da yan telefon — SHP-13 a başlık kesilmesi).
  // Tek yer: çip ya başlıkta ya profil menüsünde (ikisinde birden değil). Kapı: AppShell.SHP13a.fullTitle.test.tsx (Y578 bloğu).
  const cipBaslikta = operatorBaslikta || !phone;
  // Kimin adına kayıt yazıldığı (Y103) her genişlikte TAM yazılır; yalnız e-postayı gösteren çip dar üst çubukta kısalır, yolu kalır (Y578).
  const cipBicimi = operatorBaslikta || responsive.width >= WIDE_HEADER ? "full" : menuAltiCubuk ? "account" : "icon";
  const hesapMenusuAc = () => setHesapMenusuAcik(true);
  const cihazSurer = canAccess(userMode, "control");
  const seansGoster = snapshot.activeTreatment?.isActive === true && cihazSurer;
  /** TEL B2: cihazdan okunan değer göstermeyen sayfada «gösterilen değerler GERÇEK DEĞİL» denmez; süren seansta her sayfada değer vardır. */
  const cihazDegeriVar = !NO_DEVICE_VALUES.has(activeRoute) || snapshot.activeTreatment?.isActive === true;
  // Dar telefonda (ya da yazı büyütülmüşse) çip ekranın adını keserdi → altındaki satıra iner. YENİ-B19: 375 px'te bile «Simülasyon» ve
  // «Experiment» sözcük ortasından bölünüyordu; ölçülen temiz en dar telefon 390 px.
  const cipAltta = phone && responsive.width / fontScale < 390;
  // YENİ-B12: çip adın yanındayken uzun ad (araştırma «Deney (AI Pro)») iki satıra bölünürdü → alt menüdeki kısa ad; ekran okuyucu tam adı söyler.
  const kisaBaslik = phone && seansGoster && !cipAltta && !subPage?.title ? KISA_ETIKET[activeRoute] : undefined;
  const seansCipi = seansGoster ? <SessionChip compact={phone || responsive.contentWidth < NARROW_HEADER} onPress={() => onRouteChange("control")} /> : null;

  const profilDugmesi = userMode ? (
    <Pressable
      style={phone ? s.profileIcon : s.profileButton}
      onPress={() => setProfileMenuOpen(true)}
      accessibilityRole="button"
      accessibilityLabel={soleProfile ? t("ayarlar.bolum.hesabim") : t("kabuk.profil.degistirEtiketi")}
      accessibilityValue={phone && cihazSurer ? { text: deviceStateText(t, deviceState) } : undefined}
    >
      <ProfileIcon size={phone ? s.headerIcon.width + 1 : s.headerIcon.width - 2} color={phone ? colors.text : colors.textSecondary} />
      {phone ? (cihazSurer ? <View style={s.profileDot}><DeviceDot state={deviceState} /></View> : null) : <Text style={s.profileText}>{profileMeta?.short}</Text>}
      {phone ? null : <ChevronDown size={s.headerIcon.width - 4} color={colors.textSecondary} />}
    </Pressable>
  ) : null;

  const badgeCount = unreadCount > 99 ? "99+" : String(unreadCount);
  const badgeRoom = Math.ceil(badgeCount.length * s.badgeText.fontSize * Math.min(fontScale, BADGE_MAX_ZOOM) * BADGE_CHAR_WIDTH);
  const zil = (
    <IconButton label={t("kabuk.bildirim.baslik")} onPress={() => setShowNotifications(true)}>
      <Bell size={s.headerIcon.width} color={colors.textSecondary} />
      {unreadCount > 0 && (
        <View style={[s.badge, { minWidth: Math.max(s.badge.minWidth, badgeRoom + 2 * s.badge.paddingHorizontal) }]}>
          {/* 2.4.5 #29: satır sınırı yok — büyük yazıda sayı ".." diye kesiliyordu; eni yazıdan hesaplanır. */}
          <Text style={s.badgeText} maxFontSizeMultiplier={BADGE_MAX_ZOOM}>{badgeCount}</Text>
        </View>
      )}
    </IconButton>
  );

  // Telefonda yalnız profil simgesi (cihaz durumu noktasıyla) ve zil: Ayarlar "Daha Fazla"da, tanıtımlar ve "Bağlantıyı yenile" profil menüsünde.
  const sagBlok = (
    <View style={s.headerRight} testID="kabuk-baslik-sag">
      {cipAltta ? null : seansCipi}
      {/* Hayvan sahibi cihaz sürmez (`config/access`) → cihaz durumu ona yazılmaz; bağlantı kopunca şerit yine çıkar (tasarım s. 122). */}
      {phone || !cihazSurer ? null : <DeviceStatus showText={menuAltiCubuk} />}
      {/* AKTİF OPERATÖR (2026-08-08): tek makineyi 3-4 veteriner paylaşıyor; kaydın kimin adına yazıldığı üst çubukta görünür, dokununca
          PIN ile geçilir. CH1 · Y151: penceredeki "E-posta hesapları" hesap menüsünü açar. */}
      {!phone && cipBaslikta ? <OperatorSwitcher onBaskaHesap={hesapMenusuAc} kip={userMode} chip={cipBicimi} /> : null}
      {/* KALAN JETON (sahip isteği 2026-09-13). ⚠️ Ücretlendirme KAPALIYKEN hiçbir şey çizmez (karar backend'den gelir). */}
      <TokenBadge kompakt={phone} />
      {phone ? null : <TourButton rota={activeRoute} onListe={() => setTanitimlarAcik(true)} />}
      {phone ? profilDugmesi : zil}
      {phone ? zil : profilDugmesi}
    </View>
  );

  const cikisDugmesi = (
    <ShellNavButton label={t("kabuk.cikis.baslik")} icon={LogOut} active={false} place={rail ? "rail" : "sidebar"} onPress={handleLogout} testID="menu-cikis" />
  );

  return (
    // [S5] Yatay çentik/kamera kesiği: insets.left/right hiç okunmuyordu.
    <View style={[s.root, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {desktop ? (
        <View style={[s.sidebar, rail && s.sidebarRail, { width: responsive.sidebarWidth }]} testID="kabuk-kenar-cubugu">
          {/* Marka simgesi = UYGULAMA simgesi (giriş ekranı, kısayol, APK ile tek görsel kimlik). */}
          {rail ? null : (
            <View style={s.brand}>
              <Image source={APP_ICON} style={s.brandLogo} resizeMode="contain" />
              <Text style={s.brandTitle}>PEMF Vet</Text>
            </View>
          )}
          <ScrollView style={s.navScroll} contentContainerStyle={s.navList} showsVerticalScrollIndicator={false} testID="kabuk-menu-listesi">
            {anaOgeler.map((item) => (
              <ShellNavButton
                key={item.key}
                label={item.label}
                // UX-108: rayda simge + KISA ad (alt menünün kısa adı); tam kenar çubuğunda tam ad. Sesli okuma her zaman tam ad.
                text={rail ? KISA_ETIKET[item.key] : undefined}
                icon={item.icon}
                active={activeRoute === item.key}
                place={rail ? "rail" : "sidebar"}
                onPress={() => onRouteChange(item.key)}
                testID={`menu-${item.key}`}
              />
            ))}
            {/* UX-072: seyrek ekranlar "Daha Fazla" altında (açılır; etkin ekran içindeyse açık). Ev sahibinde kalan yok → çizilmez. */}
            {dahaOgeler.length > 0 ? (
              <ShellNavButton
                label={t("kabuk.menu.dahaFazlaEtiketi")}
                text={t("kabuk.menu.dahaFazla")}
                icon={MoreHorizontal}
                active={false}
                expanded={dahaGorunur}
                place={rail ? "rail" : "sidebar"}
                onPress={() => setDahaAcik(!dahaGorunur)}
                testID="menu-daha-fazla"
              />
            ) : null}
            {dahaGorunur && dahaOgeler.map((item) => (
              <ShellNavButton
                key={item.key}
                label={item.label}
                text={rail ? KISA_ETIKET[item.key] : undefined}
                icon={item.icon}
                active={activeRoute === item.key}
                place={rail ? "rail" : "sidebar"}
                nested
                locked={routeLock(item.key)}
                onPress={() => onRouteChange(item.key)}
                testID={`menu-${item.key}`}
              />
            ))}
            {rail && dahaGorunur ? cikisDugmesi : null}
          </ScrollView>
          {/* Kenar çubuğunda "Çıkış Yap" dipte, rotalardan AYRI durur ve kaydırılmaz; rayda "Daha Fazla"nın sonunda (ve her düzende profil menüsünde). */}
          {rail ? null : cikisDugmesi}
          {/* INC-A-7: çubuk `bottom = güvenli alan + boşluk`ta durur → yer = yükseklik + alt güvenli alan (yerel tablette "Çıkış Yap"a binmez). */}
          {menuAltiCubuk && acilDurdurYeri > 0 ? <View style={{ height: acilDurdurYeri + insets.bottom }} testID="kabuk-acil-durdur-yeri" /> : null}
        </View>
      ) : null}

      {/* [S4] Alt kenarı pencerenin altıdır (root'un doğrudan çocuğu). [S2] Swipe-gezinme yalnız NATIVE'de bağlanır:
          web'de fare sürüklemesi (metin seçimi) sekme değiştiriyordu. */}
      <KeyboardRoom
        style={s.main}
        testID="kabuk-alan"
        {...(!desktop && responsive.isNative ? panResponder.panHandlers : {})}
      >
        {/* Tek satır: ekranın adı + sağ blok. SHP-13 a / SHP-20: ad kesilmez (yer kalmazsa ikinci satıra iner). TE-14 (g): sağ blok telefonda
            iki düğmedir, sayfayı yatay kaydırmaz. */}
        <View style={[s.header, responsive.isShort && s.headerShort]} testID="kabuk-baslik">
          <View style={[s.headerRow, responsive.isShort && s.headerRowShort]} testID="kabuk-baslik-satir">
            <View style={s.headerLeft} onLayout={(e) => setTitleBox(e.nativeEvent.layout)} testID="kabuk-baslik-sol">
              {subPage?.title ? (
                <IconButton label={t("ortak.geri")} onPress={subPage.onBack} style={s.back} testID="kabuk-geri">
                  <ArrowLeft color={colors.text} size={s.headerIcon.width} />
                </IconButton>
              ) : null}
              <Text style={[s.title, !!subPage?.title && s.subTitle]} numberOfLines={2} accessibilityRole="header" accessibilityLabel={kisaBaslik && title}
                onLayout={(e) => setTitleText(e.nativeEvent.layout)} testID="kabuk-baslik-ad">{kisaBaslik ?? subPage?.title ?? title}</Text>
            </View>
            {sagBlok}
          </View>
          {phone && (operatorBaslikta || (cipAltta && seansCipi)) ? (
            <View style={s.headerExtra} testID="kabuk-baslik-alt">
              {operatorBaslikta ? <OperatorSwitcher onBaskaHesap={hesapMenusuAc} kip={userMode} chip="line" /> : null}
              {cipAltta ? seansCipi : null}
            </View>
          ) : null}
        </View>

        {/* Açık erişim (bilinçli): plan kısıtı yok; masaüstünde yalnız KURULU profiller sunulur (`installedModes`, Karşılama ile aynı kaynak). */}
        <MenuPopup visible={profileMenuOpen} onClose={() => setProfileMenuOpen(false)} title={soleProfile ? t("ayarlar.bolum.hesabim") : t("kabuk.profil.degistir")} testID="profil-menu-kart">
          {PROFILE_LIST.filter((p) => !soleProfile && (!installed || installed.has(p.mode))).map((p) => (
            <MenuItem key={p.mode} label={p.label} icon={p.icon} selected={userMode === p.mode} selectable onPress={() => void profilSec(p.mode)}
              trailing={userMode === p.mode ? <Check size={s.headerIcon.width - 2} color={colors.accent} /> : undefined} />
          ))}
          {soleProfile ? null : <MenuDivider />}
          {/* CH1 · Y151: e-posta HESAPLARI (profil ≠ hesap ≠ hekim). Etkin e-posta + açık hesap sayısı; dokununca hesap menüsü. */}
          <MenuItem
            label={`${t("kabuk.profil.epostaHesaplari")}${session?.email ? ` · ${session.email}` : ""}${hesapSayisi > 1 ? ` (+${hesapSayisi - 1})` : ""}`}
            icon={Mail}
            accessibilityLabel={t("kabuk.profil.epostaHesaplari")}
            onPress={() => { setProfileMenuOpen(false); setHesapMenusuAcik(true); }}
            testID="profil-menu-hesaplar"
          />
          {/* SHP-23 (INC-A-58 (2)): bütün tanıtım bölümleri. Gerçek cihaz sürerken / kilitliyken açılmaz — nedeni satırda. */}
          {ogretici && ogretici.bolumler.length > 0 && !ogretici.durum.bolum ? (
            <MenuItem
              label={tanitimEngeli ? `${t("ogretici.liste.baslik")} · ${tanitimEngeli}` : t("ogretici.liste.baslik")}
              icon={GraduationCap}
              disabled={!!tanitimEngeli}
              onPress={() => { setProfileMenuOpen(false); setTanitimlarAcik(true); }}
              testID="profil-menu-tanitimlar"
            />
          ) : null}
          {phone && cihazSurer ? (
            <MenuItem label={deviceStateText(t, deviceState)} icon={Unplug} accessibilityLabel={t("kabuk.baglanti.yenile")} onPress={() => pressReconnect(t, reconnect)}
              trailing={<DeviceDot state={deviceState} />} testID="profil-menu-baglanti" />
          ) : null}
          {/* SHP-13 a: başlıkta çizilmeyen hekim çipi (telefonda tek kullanıcılı kurulum) burada — hekim penceresi / operatör kaydı yolu kaybolmaz. */}
          {!cipBaslikta ? (
            <OperatorSwitcher onOpen={() => { setProfileMenuOpen(false); setOperatorOpen(true); }} kip={userMode} chip="row" />
          ) : null}
          <MenuDivider />
          {/* HASTA GÜVENLİĞİ: çıkış kabuğu (ve ACİL DURDUR erişimini) söker → seans sürerken önce onay + durdurma; boştayken de onay. */}
          <MenuItem label={hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.baslik")} icon={LogOut} onPress={handleLogout}
            accessibilityLabel={hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.etiket")} />
        </MenuPopup>

        <ToursDialog acik={tanitimlarAcik} onKapat={() => setTanitimlarAcik(false)} />
        {/* CH1 · Y151: e-posta hesapları menüsü ("Tüm hesaplardan çık" = mevcut teardown korumalı çıkış). */}
        <AccountMenu visible={hesapMenusuAcik} onClose={() => setHesapMenusuAcik(false)} onTumundenCik={handleLogout} kip={userMode} />
        {/* Menüdeki hekim / araştırmacı satırının penceresi: menü kapandıktan sonra da durur. */}
        <OperatorSwitcher onBaskaHesap={hesapMenusuAc} kip={userMode} chip="none" open={operatorOpen} onClose={closeOperator} />

        {/* ⚠️ 2026-08-13 — İKİNCİ TUR. İlk denemede şerit "daha önce eşleşilmiş mi" diye
            `getStoredDeviceId()`e bakıyordu ve eşleşme yoksa rehberi açıyordu. YANLIŞ SİNYALDİ:
            `checkHealth` HER başarılı bağlantıda kimliği saklıyor (discovery.ts) — yani aynı
            ağda bir kez bağlanmış HERKESTE kayıtlı kimlik var. Sonuç: sahada rehber hiç
            açılmadı, kullanıcı yine eski "yeniden bağlan" metnini gördü (kullanıcı bildirimi).

            Doğrusu: çevrimdışıyken TEK ve HER ZAMAN eylemli bir kapı. Rehber içinde İKİ yol da
            var — "yeniden dene" (aynı ağda geçici kopma) ve kod girişi (farklı ağ). Hangi
            durumda olduğunu TAHMİN ETMEYE çalışmıyoruz; kullanıcıya ikisini de veriyoruz. */}
        {eslesmemis && (
          <ShellBand tone="warn" icon={<Unplug />} text={t("kabuk.baglanti.eslesmemis")} action={
            <Button variant="secondary" size="sm" icon={<RefreshCw />} label={t("kabuk.baglanti.baglan")} accessibilityLabel={t("kabuk.baglanti.eslesmemis")}
              onPress={() => setRehberAcik(true)} testID="eslesme-banner" />
          } />
        )}
        {connectionQuality === "offline" && !eslesmemis && (
          <ShellBand tone={pcKapandi ? "info" : "warn"} icon={<Unplug />} text={pcKapandi ? t("guvenlik.mandal.pcKapandi") : cihazDegeriVar ? t("kabuk.baglanti.gercekDegil") : t("kabuk.baglanti.baglantiYok")} action={
            <Button variant="secondary" size="sm" icon={<RefreshCw />} label={t("kabuk.baglanti.baglan")} accessibilityLabel={onDeviceScreen ? t("kabuk.baglanti.yenile") : t("kabuk.baglanti.secenekleriAc")}
              loading={retrying} onPress={() => { if (!onDeviceScreen) return setRehberAcik(true); setRetrying(true); reconnect(); }} testID="conn-banner" />
          } />
        )}
        <DevicePairingGuide
          visible={rehberAcik}
          onClose={() => { setRehberAcik(false); setChangingDevice(false); }}
          neden={eslesmemis ? "eslesmemis" : changingDevice ? "change" : undefined}
        />

        {/* D1.37: kayıt DB'si açılamadıysa (göç bekliyor / bozuk) seanstan ÖNCE söyle — 503'ü hasta masadayken
            öğrenmek yerine. Hiçbir şeyi kapılamaz; ACİL DURDUR çalışır. */}
        <RecordDbBand />
        {/* ODD B-6: seans / sürüş varken MLX alan sensörü düştüyse her ekranda görünür (zil listesine sessizce düşüyordu). */}
        <FieldSensorBand />
        {/* TD1 (K1 / K2): cihaz kartının yazılımı uyumsuz / doğrulanamadı — her ekranda, kalıcı; hiçbir şeyi kapılamaz. */}
        <StmCompatBand />
        {/* D1.81 · Y4: acil durdurma MANDALLIYKEN her ekranda neden + "Sıfırla" (sıfırlama BAŞLATMAZ). */}
        <EstopLatchBand />
        <UpdateBanner />
        {/* Mobil oto-güncelleme (2026-08-08): Android'de yeni APK varsa tek dokunuşla
            indirip kurar — kullanıcı siteden tekrar indirmez. Seans sürerken gizlenir. */}
        <MobileUpdateBanner page={activeRoute} />
        {/* Y118: veri klasörü AĞ PAYLAŞIMINDA (SQLite orada güvenilir değil) — giderilene kadar, donanım çalışırken gizli. */}
        <DataRootNetBand />
        {/* Sürüm farkı BİLGİSİ (bloklamaz, kapatılabilir, seansta gizli) — sahip kararı 2026-08-22 */}
        <VersionGapBanner page={activeRoute} />

        {/* C15 (Y792) · HASTA GÜVENLİĞİ: Android'de ekranın kendi ACİL DURDUR'u kaydırılan alanın DIŞINDA durur; sayfa kayarken de ilk dokunuşta basılır. */}
        <PinnedStopProvider>
        <PinnedStopOutlet render={(stop) => <View style={s.pinnedStop} testID="kabuk-acil-durdur-yuvasi">{stop}</View>} />
        <ScrollView
          style={{ marginBottom: landscapeStopSpace }}
          contentContainerStyle={[
            s.content,
            // Yüzen ACİL DURDUR sayfanın son satırını örtmesin (kenar çubuğunda düğme menünün altındadır, içeriğe binmez).
            menuAltiCubuk ? null : { paddingBottom: contentEndSpace(!desktop, responsive.isShort) + (desktop ? 0 : insets.bottom) },
          ]}
          keyboardShouldPersistTaps="handled"
          ref={kaydirmaRef}
          // UX-098: kaydırma / içerik boyu / kabuk boyutu değişince "ekranın kendi ACİL DURDUR'u görünür mü" yeniden ölçülür.
          onScroll={gorunurAlanDegisti}
          onFocus={fieldEvents.onFocus}
          scrollEventThrottle={SCROLL_THROTTLE_MS}
          // INC-G1-4: Android yerelde kısılan SON kaydırma olayı sonradan gönderilmez → savrulma / sürükleme bitişinde de yeniden ölç.
          onMomentumScrollEnd={gorunurAlanDegisti}
          {...coastingTap}
          onScrollEndDrag={(e) => {
            gorunurAlanDegisti();
            coastingTap?.onScrollEndDrag(e);
          }}
          onContentSizeChange={gorunurAlanDegisti}
          // [S2] Gerçek içerik genişliği (kap − iki kat iç boşluk) ölçülür ve aşağı taşınır.
          onLayout={(e) => {
            setIcerikGenislik(Math.max(0, Math.round(e.nativeEvent.layout.width) - 2 * s.content.paddingHorizontal));
            gorunurAlanDegisti();
            fieldEvents.onLayout?.(e);
          }}
        >
          <ShellLayoutProvider value={icerikGenislik}>
            <ScrollToProvider value={scrollTo}><SubPageProvider value={setSubPage}><KendiDurdurmaSaglayici><MenuStopBarProvider value={Platform.OS === "web" && menuAltiCubuk && menuStopDrawn}>{children}</MenuStopBarProvider></KendiDurdurmaSaglayici></SubPageProvider></ScrollToProvider>
          </ShellLayoutProvider>
        </ScrollView>
        </PinnedStopProvider>
      </KeyboardRoom>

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
        // yüzen çubuk (telefon / ray) A-51 / UX-098 ile aynen gizlenir. Kapı: AppShell.UX023.decision10.test.tsx.
        gizle={menuAltiCubuk || coveredByWindow ? false : kendiDurdurmasiVar}
        {...(menuAltiCubuk
          ? { sol: insets.left + STOP_BAR_MENU_MARGIN, genislik: responsive.sidebarWidth - 2 * STOP_BAR_MENU_MARGIN, onYukseklik: setAcilDurdurYeri, onDrawn: setMenuStopDrawn }
          : rail
            ? { sol: insets.left + responsive.sidebarWidth + STOP_BAR_GAP, onYukseklik: setFloatingBarHeight }
            : { onYukseklik: setFloatingBarHeight })}
      />

      {/* [S4] Klavye açıkken alt bar UNMOUNT edilir: edge-to-edge'de zaten klavyenin altında
          kalıyordu, eski Android'de ise klavyenin üstüne binip 64 px çalıyordu. */}
      {!desktop && !(typing.open && responsive.isNative) ? (
        <View
          testID="kabuk-alt-menu"
          ref={navFit.bar}
          onLayout={navFit.onLayout}
          style={[
            s.bottomNav,
            {
              paddingBottom: insets.bottom + s.bottomNav.paddingTop,
              paddingLeft: Math.max(insets.left, s.bottomNav.paddingTop),
              paddingRight: Math.max(insets.right, s.bottomNav.paddingTop),
            },
          ]}
        >
          {primaryItems.map((item) => (
            <ShellNavButton
              key={item.key}
              label={item.label}
              text={KISA_ETIKET[item.key]}
              icon={item.icon}
              active={activeRoute === item.key}
              place="bottom"
              fit={navFit.fit}
              onPress={() => openRoute(item.key)}
              testID={`menu-${item.key}`}
            />
          ))}
          {/* UX-109: ev sahibinde "Daha Fazla" yalnız Çıkış açıyordu → kalan rota yoksa çizilmez (çıkış profil menüsünde). */}
          {moreRoutes.length > 0 ? (
            <ShellNavButton label={t("kabuk.menu.dahaFazlaEtiketi")} text={t("kabuk.menu.dahaFazla")} icon={MoreHorizontal} active={moreActive}
              place="bottom" fit={navFit.fit} onPress={() => setShowMore(true)} testID="menu-daha-fazla" />
          ) : null}
        </View>
      ) : null}

      {!desktop ? (
        <MenuPopup visible={showMore} onClose={() => setShowMore(false)} title={t("kabuk.menu.dahaFazla")} testID="kabuk-daha-fazla">
          {moreRoutes.map((item) => (
            <MenuItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              selected={activeRoute === item.key}
              selectable
              current={activeRoute === item.key}
              locked={routeLock(item.key)}
              onPress={() => { openRoute(item.key); setShowMore(false); }}
              testID={`menu-${item.key}`}
            />
          ))}
          <MenuDivider />
          {/* Çıkış rota DEĞİL → onRouteChange çağrılmaz, menü işleyicinin içinde kapanır. */}
          <MenuItem label={t("kabuk.cikis.baslik")} icon={LogOut} accessibilityLabel={t("kabuk.cikis.etiket")} onPress={handleLogout} testID="menu-cikis" />
        </MenuPopup>
      ) : null}

      <MenuPopup visible={showNotifications} onClose={() => setShowNotifications(false)} title={t("kabuk.bildirim.merkezBaslik")} actions={<NotificationActions />}>
        <NotificationCenter maxVisible={20} />
      </MenuPopup>
    </View>
  );
}

/** Üst çubukta hekimin e-postası bu pencere genişliğinden itibaren tam yazılır; altında "Hesap", rayda yalnız simge. */
const WIDE_HEADER = 1440;
/** İçerik bundan darsa seans çipinde hayvanın adı yazılmaz (sesli okumada kalır). */
const NARROW_HEADER = 760;

const createStyles = (d: Design) =>
  StyleSheet.create({
    root: { flex: 1, flexDirection: "row", backgroundColor: colors.background },
    // ⚠️ `width` BURADA DEĞİL: kabuk türüne göre verilir (theme/layout.ts tek kaynak).
    sidebar: { backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.line, paddingHorizontal: d.space.sm, paddingBottom: d.space.lg },
    sidebarRail: { paddingHorizontal: d.space.xs, paddingTop: d.space.sm, paddingBottom: 0 },
    brand: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.layout.topBar, paddingHorizontal: d.space.xs },
    brandLogo: { width: d.space.xxl + d.space.xs, height: d.space.xxl + d.space.xs, borderRadius: radius.control },
    brandTitle: { color: colors.text, fontSize: d.type.row, fontWeight: "700" },
    navScroll: { flex: 1 },
    navList: { gap: 2, paddingVertical: d.space.sm },
    main: { flex: 1 },
    header: { borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: d.layout.edge },
    headerShort: { paddingVertical: 0 },
    // SHP-13 a: satır SARAR — çok kişili kurulumda hekim adı + çip + düğmeler sığmazsa sağ blok alt satıra iner, ekranın adı kesilmez.
    headerRow: { flexDirection: "row", flexWrap: d.phone ? "nowrap" : "wrap", alignItems: "center", gap: d.space.sm, minHeight: d.layout.topBar, paddingVertical: d.space.xs },
    headerRowShort: { minHeight: d.control.min + d.space.xs, paddingVertical: 0 },
    headerLeft: { flex: 1, minWidth: d.phone ? 0 : d.type.screen * 7, flexDirection: "row", alignItems: "center" },
    // Ok, öteki sayfaların başlığıyla aynı sol kenardan başlar.
    back: { alignItems: "flex-start" },
    headerRight: { flexShrink: d.phone ? 0 : 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", flexWrap: d.phone ? "nowrap" : "wrap", gap: d.phone ? 0 : d.space.sm, marginLeft: "auto" },
    headerExtra: { flexDirection: "row", alignItems: "center", gap: d.space.sm, paddingBottom: d.space.sm },
    headerIcon: { width: d.control.icon + 1 },
    title: { flexShrink: 1, color: colors.text, fontSize: d.type.screen, fontWeight: "700" },
    /** Ekranın adı ile yanında çıkan balon arası. */
    titleGap: { width: d.space.lg },
    // "Yedek ve veri saklama" 384 px'te okla birlikte tek satıra sığar (tasarım s. 149).
    subTitle: { fontSize: d.type.section, marginLeft: -d.space.sm },
    profileButton: { flexDirection: "row", alignItems: "center", gap: d.space.sm, minHeight: d.control.min, paddingHorizontal: d.space.md, borderRadius: radius.control, borderWidth: 1, borderColor: colors.controlLine },
    profileText: { color: colors.text, fontSize: d.type.body, fontWeight: "500" },
    profileIcon: { alignItems: "center", justifyContent: "center", minWidth: d.control.min, minHeight: d.control.min },
    profileDot: { position: "absolute", right: d.space.md - 2, bottom: d.space.md - 1 },
    // [S6/S7-10] en ve boy TABAN: "99+" yana, büyük yazı aşağı büyütür; kırpılmaz.
    badge: { position: "absolute", top: 2, right: 0, minWidth: d.type.body + 5, minHeight: d.type.body + 5, paddingHorizontal: d.space.xs, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
    badgeText: { color: colors.onAccent, fontSize: d.type.small, fontWeight: "700" },
    content: { gap: d.layout.gap, paddingHorizontal: d.layout.edge, paddingVertical: d.phone ? d.space.md : d.layout.gap },
    pinnedStop: { paddingHorizontal: d.layout.edge, paddingTop: d.phone ? d.space.md : d.layout.gap },
    bottomNav: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", paddingTop: d.space.xs, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
  });
