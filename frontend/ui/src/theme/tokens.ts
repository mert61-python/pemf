// Author: mertaygn, cglrgrkn
import { Dimensions, Platform } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import { breakpoints } from "@/theme/breakpoints";

// ── RESPONSIVE ÖLÇEK ─────────────────────────────────────────────────────────
// Tüm boyutlandırma (spacing/typography/radius + bileşenlerdeki ham sayılar) bu
// fabrikadan geçer → her telefon boyutunda orantılı görünür. Referans genişlik 375px
// (yaygın telefon). Çok küçük (~320) ve çok büyük (tablet) ekranlarda aşırıya kaçmasın
// diye clamp'lenir. Uygulama açılışında cihaz genişliğinden bir kez hesaplanır (portre).
const BASE_WIDTH = 375;

/**
 * ÖLÇEK TAVANI — ortama göre.  [S1, 2026-09-04 denetimi · sahip kararı: %110]
 * ÖLÇÜLEN DURUM: tek tavan (1,30) vardı ve kısa kenarı 488 px'i geçen HER yüzey (tablet, WebView2
 * penceresi, LAN tarayıcısı, DPI'lı dizüstü) ona yapışıyordu → kenar çubuğu 322 px, gövde yazısı
 * 17 px, `maxWidth: rs(1100)` 1430 px. PC'de "telefon büyütmesi" görünümünün ve tablet dikeyde
 * içeriğe 352 px kalmasının kökeni buydu.
 * ⚠️ TELEFON FORMÜLÜ BİREBİR KORUNUR (native kısa kenar < 600) → APK'da sıfır fark.
 * GERİ ALMA: `OLCEK_TAVAN_BUYUK_EKRAN = 1.30` (tek satır) → eski davranış.
 */
export const OLCEK_TAVAN_BUYUK_EKRAN = 1.1;
export const OLCEK_TAVAN_TELEFON = 1.3;
/** Native'de "büyük ekran" sınırı = Android sw600dp tablet sınırı. */
const NATIVE_BUYUK_KISA_KENAR = 600;

const _win = Dimensions.get("window");
const _screenW = Math.min(_win.width, _win.height) || BASE_WIDTH; // kısa kenar (portre genişliği)
// Web'de PC penceresi hiçbir zaman 480 px'in altına inmez; telefon tarayıcısı (LAN) telefon
// formülünde kalsın diye eşik `breakpoints.phone`.
const _buyukEkran = Platform.OS === "web" ? _screenW >= breakpoints.phone : _screenW >= NATIVE_BUYUK_KISA_KENAR;
const SCALE = Math.min(Math.max(_screenW / BASE_WIDTH, 0.85), _buyukEkran ? OLCEK_TAVAN_BUYUK_EKRAN : OLCEK_TAVAN_TELEFON);
/** Etkin ölçek (test ve kapı için dışa aktarılır). */
export const OLCEK = SCALE;

/** responsive size — ham pikseli cihaza göre ölçekle (yuvarlanmış). Hard-coded boyut yerine kullan. */
export function rs(size: number): number {
  return Math.round(size * SCALE);
}

/** responsive font — metinler için biraz daha yumuşak ölçek (aşırı büyümesin). */
export function rf(size: number): number {
  const softScale = 1 + (SCALE - 1) * 0.7;
  return Math.round(size * softScale);
}

/**
 * DOKUNMA HEDEFİ TABANLARI — ölçekle KÜÇÜLMEZ.  [S3, 2026-09-04 responsive denetimi]
 * `rs(44)` 320 px telefonda 38 px'e iniyordu: tam da dokunmanın en zor olduğu cihazda hedef
 * WCAG/Android alt sınırının altına düşüyordu. Taban `Math.max` ile korunur, büyük ekranda büyür.
 */
export const touch = {
  /** Birincil dokunma hedefi (düğme, ikon-düğme, satır). */
  min: Math.max(44, rs(44)),
  /** Çip/segment gibi ikincil hedefler. */
  sm: Math.max(40, rs(40)),
  /** Standart hitSlop. */
  slop: { top: 8, bottom: 8, left: 8, right: 8 },
  /**
   * Komşu hedefler arası boşluğa göre GÜVENLİ hitSlop: kural `hitSlop ≤ gap/2`.
   * (Bobin seçicide 8 px hitSlop + 3 px gap ile dokunma alanları üst üste biniyordu → yanlış bobin.)
   */
  slopFor(gap: number) {
    const v = Math.max(0, Math.floor(gap / 2));
    return { top: v, bottom: v, left: v, right: v };
  },
  /**
   * DOKUNULABİLİR metnin taban punto'su (ampirik-4/ekranA-10).
   * "Şifremi unuttum?", "Hesabınız yok mu?" gibi bağlantılar `rf(11)` ile 320 px'te 9 px'e düşüyordu:
   * hem okunmuyor hem de dokunma hedefi metin kutusuyla sınırlı kalınca 20 px'e iniyordu.
   * Süsleme metinleri için DEĞİL — yalnız dokunulabilir metinlerde kullanılır.
   */
  linkFont: Math.max(12, rf(11)),
};

/**
 * EKRAN-KONTEYNER GENİŞLİK TAVANLARI — ÖLÇEKSİZ (CSS px).  [S1, 2026-09-04]
 * `maxWidth: rs(1100)` PC'de 1430 px'e çıkıyordu: "en fazla 1100 px" niyetinin tam tersi.
 * maxWidth bir tavandır, telefon-içi orantı değil → `rs()` ile ÇARPILMAZ.
 * `alan`: tek bir FORM ALANI tavanı (ParamField). 1430 px'lik içerikte flex:1 alanlar 340 px'e
 * yayılıp ortalanmış üç haneli sayıyı okunmaz kılıyordu; kabul ölçütü ≤ 260 px (ekranB-12).
 */
export const layoutMax = { icerik: 1100, genis: 1200, aiHub: 980, ayar: 900, modal: 900, alan: 260 } as const;

/**
 * SİSTEM YAZI ÖLÇEĞİ TAVANI (sahip kararı 2026-09-04: 1,2).  [S6]
 * `allowFontScaling={false}` ASLA kullanılmaz — görme zorluğu olan operatörün tercihi tamamen
 * kapatılmaz, yalnız tavanlanır. Varsayılan `fonts.ts::withTextDefaults` içinde uygulanır.
 */
export const MAX_FONT_SCALE = 1.2;

/**
 * RENK — onaylı tasarım (Y784 "A": petrol yeşili + bobin teli sarısı; `DENETIM/ZINCIR/tg/tasarim/tokens.json`).
 * YENİ KOD ilk bölümdeki ANLAM adlarını kullanır. İkinci bölüm ESKİ adlardır: henüz yeni parçalara geçmemiş ekranlar aynı rolü yeni renk
 * ailesiyle görsün diye durur; sayıları yalnız azalır (`legacyTokenRatchet.test.ts`), son kullanan kalkınca ad da silinir.
 * ⚠️ Değerler DÜZ yazılır: `tests/test_UX065_…` başlatıcının renklerini bu bloktan okuyarak kilitler.
 */
export const colors = {
  /** Ekran zemini ve giriş kutusunun içi. */
  background: "#071A1C",
  /** Panel, menü, pencere. */
  surface: "#0C2628",
  /** Kapalı düğme ve açılan menü zemini. */
  surfaceAlt: "#123336",
  /** Seçili satır / sekme, nötr rozet, simge yuvası. */
  surfaceSelected: "#1A4144",
  /** Bölme çizgisi (süs). */
  line: "#1F4346",
  /** Düğme ve kutu kenarı: zeminde ≥ 3 : 1 (WCAG 1.4.11). */
  controlLine: "#4F8583",
  text: "#EEF6F3",
  textSecondary: "#BCD3CD",
  textTertiary: "#93B2AC",
  /** Tek vurgu: asıl düğme, seçili öğe, bağlantı. Üstüne `onAccent` yazılır. */
  accent: "#FFC24B",
  onAccent: "#1D1600",
  accentSoft: "#2C2A16",
  good: "#8FE3AB",
  goodSoft: "#123A2A",
  warn: "#FFB98A",
  warnSoft: "#3A2416",
  warnLine: "#B06A3B",
  /** ACİL DURDUR ve geri alınamaz silme; üstüne `onStop`. */
  stop: "#CF2030",
  onStop: "#FFFFFF",
  /** Sürüş yokken ACİL DURDUR: koyu ama kenarı canlı, yine basılabilir. */
  stopIdle: "#7F1D1D",
  stopIdleLine: "#EF4444",
  /** Grafik ve ölçüm verisi. */
  data: "#62AEAA",
  dataDeep: "#1F4B4E",
  dataPale: "#CDEEEA",
  /** Hata yazısı, silme düğmesinin yazısı. */
  dangerText: "#FF9F9A",
  dangerLine: "#C4545A",
  /** Pencere arkasındaki perde. */
  scrim: "rgba(2,10,11,0.72)",
  /** Fotoğraf / kamera kutusunun zemini. */
  media: "#030C0D",
  /** Karekod: kamera yalnız siyah-beyazı güvenle seçer. */
  codePaper: "#FFFFFF",
  codeInk: "#000000",

  // ── ESKİ ADLAR ──
  bg: "#071A1C",
  bgAlt: "#0A2022",
  panel: "#0C2628",
  panelSoft: "#123336",
  border: "#1F4346",
  textMuted: "#BCD3CD",
  textSubtle: "#93B2AC",
  /** Yalnız yazı ve simge (zeminde 5,5 : 1). Üstüne beyaz yazılmaz (3,2 : 1): dolu düğme `Button`dır. */
  primary: "#3F9D98",
  primarySoft: "#1A4144",
  /** UX-075 (Y562): beyaz yazılı SEÇİLİ sekme / dolu düğme zemini, 6,4 : 1. `primary` yazı / çizgi rengi olarak kalır. */
  primaryStrong: "#1C6A67",
  success: "#3FBF79",
  successSoft: "#123A2A",
  warning: "#F0A04B",
  warningSoft: "#3A2416",
  danger: "#EF4444",
  /** TG 3: tehlikeli ONAY düğmesinin zemini, beyaz yazıyla 5,4 : 1. */
  dangerStrong: "#CF2030",
  dangerSoft: "#43191F",
  cyan: "#FFC24B",
  violet: "#62AEAA",
  magenta: "#62AEAA",
  white: "#FFFFFF"
};

/** ESKİ boşluk basamağı (ölçekli: PC'de 4 / 9 / 13 / 18 / 26 / 35). Yeni parçalar `useDesign().space` kullanır. Değerleri DEĞİŞTİRME:
 *  ekranların kendi ACİL DURDUR düğmesinin boyu (Kontrol, Ana Ekran) buradan gelir ve küçülemez (Y221, Y551). */
export const spacing = {
  xs: rs(4),
  sm: rs(8),
  md: rs(12),
  lg: rs(16),
  xl: rs(24),
  xxl: rs(32)
};

/**
 * Y330 (sahip 26-11; Y60 DEĞİŞTİ): ekranın KENDİ ACİL DURDUR düğmesi aşağı kaydırırken görünür alanda KALIR — YENİ düğme eklenmez.
 * Masaüstü (WebView2), telefon (Chrome) ve web istemcisi react-native-web'dir (APK derlenmez — hoca kararı) → CSS `position: sticky`:
 * AppShell'in içerik ScrollView'ı kaydırma kabıdır. Düğme akıştaki YERİNİ korur (sabit / fixed DEĞİL) → hiçbir denetimi kalıcı örtmez.
 * ⚠️ sticky öğeyi yalnız KENDİ ebeveyninin kutusunda tutar → düğme ekran kabının DOĞRUDAN çocuğu olmalı (kart içinde kalırsa kartla gider).
 * A-51 aynen (ekran düğmeyi çizdikçe kayan ACİL DURDUR gizli); Y221 profil barı ayrı bileşen — DEĞİŞMEZ. Yerelde (yapışkan yok) akışta.
 * GI3 GB-B4: Kontrol + Ana Ekran TEK kaynak (eskiden yalnız ControlScreen'deydi; Ana Ekran düğmesi kaydırınca görünür alandan çıkıyordu).
 */
export const YAPISKAN_ACIL_DURDUR: ViewStyle | null =
  Platform.OS === "web"
    ? ({
        position: "sticky",
        top: spacing.sm,
        zIndex: 50,
        shadowColor: "#000",
        shadowOpacity: 0.5,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      } as unknown as ViewStyle)
    : null;

/**
 * Satıra sığmayan kesintisiz parçayı (dosya yolu, adres) böler; sığan sözcük ortadan bölünmez. Eni yazısından gelen ya da yan yana dizilen
 * kutunun yazısına konur: tarayıcı orada parçayı bölmeden önce kutuyu parça kadar genişletiyor. Telefon uygulaması bunu kendisi yapar.
 */
export const WRAP_LONG_PART: TextStyle | null = Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as unknown as TextStyle) : null;

/** KÖŞE — tasarımda ÜÇ değer var: denetim 6, panel 10, çip tam yuvarlak; ölçekle büyümez. Eski adlar bu üçüne bağlanır. */
const CONTROL_RADIUS = 6;
const PANEL_RADIUS = 10;
export const radius = {
  control: CONTROL_RADIUS,
  panel: PANEL_RADIUS,
  pill: 999,
  // ── ESKİ ADLAR ──
  sm: CONTROL_RADIUS,
  md: CONTROL_RADIUS,
  lg: PANEL_RADIUS,
  xl: PANEL_RADIUS,
  full: 999,
  card: PANEL_RADIUS,
  btn: CONTROL_RADIUS,
};

/** UX-075 (Y562): EN KÜÇÜK YAZI 12 px — `small` / `caption` ölçekle 12'nin ALTINA inmez (320 px telefonda rf(11) = 10 idi);
 *  büyük ölçekte büyüme sürer. Sabit küçük punto yazan bileşenler de bu tabanı kullanır (`typography.small`). */
const EN_KUCUK_PUNTO = 12;

/** ESKİ yazı basamağı. Yeni parçalar `useDesign().type` kullanır (telefonda en küçük 14, bilgisayarda 13). */
export const typography = {
  title: rf(24),
  subtitle: rf(16),
  body: rf(14),
  caption: Math.max(EN_KUCUK_PUNTO, rf(12)),
  small: Math.max(EN_KUCUK_PUNTO, rf(11))
};

/**
 * GÖLGE — tasarımda paneller DÜZ: ayrımı zemin rengi ve 1 px çizgi verir. Yalnız içeriğin ÜSTÜNDE açılan katman (menü, balon) gölgelidir.
 */
type ElevationKey = "floating";
const nativeShadow: Record<ElevationKey, ViewStyle> = {
  floating: { shadowColor: "#000", shadowOpacity: 0.45, shadowRadius: 34, shadowOffset: { width: 0, height: 14 }, elevation: 14 },
};
const webShadow: Record<ElevationKey, ViewStyle> = {
  floating: { boxShadow: "0 14px 34px rgba(0,0,0,0.45)" },
};

/** Platforma uygun gölge: native shadow* prop'ları, web'de boxShadow. */
export function elevation(key: ElevationKey): ViewStyle {
  return (Platform.OS === "web" ? webShadow : nativeShadow)[key];
}

/** Uygulamada gradyan YOK. Bu iki çift yalnız başlatıcının renk kilidi (`tests/test_UX065_…`) okuduğu için durur: vurgulu yazı ve hata yazısı. */
export const gradients = {
  primary: ["#FFC24B", "#FFC24B"] as [string, string],
  danger: ["#FF9F9A", "#CF2030"] as [string, string],
};

/** Aynı kilidin okuduğu saydam yüzey (panel rengi); uygulamada saydam yüzey kullanılmaz. */
export const glass = {
  bg: "rgba(12,38,40,0.92)",
};

// Hareket: basma yayı ve kısa geçişler (built-in Animated).
export const motion = {
  fast: 140,
  base: 220,
  slow: 380,
  pressScale: 0.97,
  spring: { damping: 15, stiffness: 210, mass: 0.7 },
};
