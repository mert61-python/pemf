// Author: mertaygn, cglrgrkn
import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useCallback, useMemo } from "react";
import { StyleSheet, Text, View, Animated, AccessibilityInfo, Platform, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CircleCheck, CircleX, Info, type LucideIcon } from "lucide-react-native";
import { closeButtonTargets, dropBelowRows, endBeforeClose, liftOverStops, ownStopTargets, toastAvoidTargets } from "@/components/ui/ownStops";
import { bottomMenuSpace, STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius, WRAP_LONG_PART } from "@/theme/tokens";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";
import { useResponsive } from "@/hooks/useResponsive";
import { useKeyboardLift } from "@/hooks/useKeyboardLift";
import { setToastHandler } from "@/services/toastBridge";
import type { Olculebilir } from "@/utils/visibleArea";
import { AltTostBandi } from "@/components/ui/lowToastBand";
import { HeaderToastAreaContext, type HeaderToastArea } from "@/components/ui/headerToastArea";
import { ToastContentContext } from "@/components/ui/ModalToast";
import { useFloatingStopHeight, useTopWindow } from "@/components/ui/openWindows";
import { TopLayer } from "@/components/ui/TopLayer";
import { tanitimDeposu, useTanitimDurumu } from "@/tutorial/tourCard";

type ToastType = "success" | "error" | "info";

interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
  /** Gösterildiği andaki "dünya" (tanıtım nesli). */
  nesil: number;
}

interface ToastContextValue {
  /** INC-A-8: gösterildi mi — hata tostu görünürken info / success YUTULUR (false); çağıran buna göre davranabilir. */
  showToast: (message: string, type?: ToastType) => boolean;
}

/** DA-28 (K-d65): ekranda kalma süresi metnin UZUNLUĞUNA göre — 3 sn'de dört satırlık uyarı okunamıyordu. Kısa ileti eskisi gibi 3 sn. */
export const TOST_ASGARI_MS = 3000;
const TOST_KARAKTER_MS = 70; // ~14 karakter / sn (yavaş okuma) + ilk bakış payı
const TOST_ILK_BAKIS_MS = 1000;
export const TOST_AZAMI_MS = 20_000;
export const tostSuresi = (metin: string): number =>
  Math.min(TOST_AZAMI_MS, Math.max(TOST_ASGARI_MS, TOST_ILK_BAKIS_MS + metin.length * TOST_KARAKTER_MS));

/** GK6 YENİ-A4: web'de açık pencerenin (body'de z-index 9999) üstünde, öğretici kartının ve ACİL DURDUR'un (`GES_WEB_KATMAN`) altında. */
const WEB_LAYER = Platform.OS === "web" ? ({ position: "fixed", zIndex: 10_000 } as unknown as ViewStyle) : null;

/** Üstteki iletinin inebileceği en dar en ve girişte yukarıdan kaydığı yol (px). */
const MIN_WIDTH = 160;
const RISE = 20;

/** Bir harfin ortalama eni, yazı boyunun katı (kalın yazı; satır kırılma payıyla). */
const CHAR_WIDTH = 0.6;

/** Zemin panel rengi, tür kenarda ve simgede (tasarım s. 5): renkli zeminde beyaz yazı okunmuyordu (yeşilde 2,3:1). */
const TONES: Record<ToastType, { edge: string; symbol: string; Icon: LucideIcon }> = {
  success: { edge: colors.good, symbol: colors.good, Icon: CircleCheck },
  error: { edge: colors.dangerLine, symbol: colors.dangerText, Icon: CircleX },
  info: { edge: colors.controlLine, symbol: colors.accent, Icon: Info },
};

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const s = useDesignStyles(createStyles);
  // UX-107 (telefon): tost başlığın TAMAMINI 4 sn örtüyordu (zil / dişli / profil dokunulamıyordu) → alt menü kabuğunda ALTTA, alt
  // menünün ve yüzen ACİL DURDUR yerinin üstünde (çubuğu örtmez). Masaüstü / rayda (alt menü yok) üstte kalır.
  const responsive = useResponsive();
  // Açık pencere telefonda alttan gelir ya da ortadadır: ileti menünün başlığını, yazılan kutuyu örtüyordu → pencere varken üstte.
  const topWindow = useTopWindow();
  const altta = responsive.shellKind === "bottom" && topWindow === null;
  const typing = useKeyboardLift();
  // INC-A-1 (G5K-GY-1): altta giriş / çıkış kayması tost ile ACİL DURDUR çubuğu arasındaki boşluğu (`STOP_BAR_GAP`) AŞMAZ — +20 tostu
  // çubuğun üst ≈ 8 px'ine bindiriyordu.
  const kayma = altta ? STOP_BAR_GAP : -RISE;
  const kaymaRef = useRef(kayma);
  kaymaRef.current = kayma;
  const [gelen, setToast] = useState<ToastMessage | null>(null);
  // BG51: tanıtımda çıkan "Hayvan başarıyla kaydedildi" tanıtım kapanınca gerçek ekranda kalmaz (gerçekte kayıt yok; tersi de aynı). Hata
  // iletisi kalır: tanıtım sürerken gerçek karttan gelmiş olabilir (DA-33).
  const { nesil } = useTanitimDurumu();
  const toast = gelen !== null && gelen.type !== "error" && gelen.nesil !== nesil ? null : gelen;
  // INC-A-1: altta tostun ölçülen yüksekliği (bant = alt boşluk + yükseklik; ölçülmeden önce en az dokunma hedefi kadar sayılır).
  const [tostYukseklik, setTostYukseklik] = useState(0);
  // useRef: Animated.Value'lar her render'da YENİDEN oluşturulmasın (eskiden her render'da
  // new Animated.Value → animasyon stale değerlere bağlanıyor + gereksiz alokasyon).
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-20)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ekrandaki = useRef<ToastMessage | null>(null);

  // Unmount'ta bekleyen gizleme-zamanlayıcısını temizle (iptal-edilmeyen setTimeout sızıntısı önle).
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  // YÜKSEK fix: showToast STABİL referans olmalı. Eskiden her render'da yeniden yaratılıyordu → tüm
  // useToast tüketicileri render + [showToast] bağımlılıklı effect'ler yeniden çalışırdı. En tehlikelisi:
  // AiHubScreen otonom AI-Pro tedavi effect'i showToast'ı deps'ten ÇIKARMAK zorunda kalmıştı (yoksa her
  // toast otonom tedaviyi YENİDEN BAŞLATIRDI). useCallback([]) ile artık deps'e güvenle eklenebilir.
  const showToast = useCallback((message: string, type: ToastType = "info"): boolean => {
    // DÜŞÜK fix: aktif bir HATA toast'ı görünürken daha düşük öncelikli (info/success) yeni toast onu
    // EZMESİN → kritik medikal uyarı yutulmaz. (Yeni bir HATA her zaman gösterilir + ezer.)
    if (ekrandaki.current?.type === "error" && type !== "error") return false;
    const newToast = { id: Math.random().toString(), message, type, nesil: tanitimDeposu.durum().nesil };
    ekrandaki.current = newToast;
    setToast(newToast);

    // A11y (#66): toast görsel + kendiliğinden kaybolur → ekran-okuyucu kullanan operatör HATA/uyarıyı
    // (ör. "durdurulamadı — ACİL DURDUR") kaçırmasın. Hata/uyarıları TalkBack/VoiceOver'a duyur.
    if (type === "error") {
      AccessibilityInfo.announceForAccessibility(message);
    }

    // Önceki gizleme zamanlayıcısını iptal et — art arda toast'larda erken kapanma/yığılma önle.
    if (hideTimer.current) clearTimeout(hideTimer.current);

    opacity.setValue(0);
    translateY.setValue(kaymaRef.current);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true })
    ]).start();

    hideTimer.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: kaymaRef.current, duration: 300, useNativeDriver: true })
      // #91: fade-out KESİLİRSE (fade sırasında yeni toast gelip animasyonu keserse) finished=false →
      // yeni toast'ı ANINDA yok etme; yalnız animasyon TAMAMLANDIYSA temizle.
      ]).start(({ finished }) => { if (finished) { setToast(null); ekrandaki.current = null; } });
    }, tostSuresi(message));
    return true;
  }, []); // yalnız stable ref'lere (opacity/translateY/hideTimer) + setToast'a kapanır → bağımlılık yok

  // GK6 YENİ-2: yalnız TAM bu metin ekrandaysa kapanır — araya giren başka hata (ör. "durdurma doğrulanamadı") yerinde kalır.
  const kapat = useCallback((message: string) => {
    if (ekrandaki.current?.message !== message) return;
    ekrandaki.current = null;
    setToast(null);
  }, []);

  // F-6: service katmanı (apiClient) toast gönderebilsin diye handler'ı kaydet.
  useEffect(() => setToastHandler(showToast, kapat), [showToast, kapat]);

  const contextValue = useMemo(() => ({ showToast }), [showToast]);
  // GK6 YENİ-A4: telefon uygulamasında pencere açıkken ileti en üstteki pencerenin içinde çizilir.
  const inWindow = topWindow !== null && Platform.OS !== "web";
  // INC-A-2: klavye açıkken (APK kenardan kenara — pencere DARALMAZ) alt menü payının YERİNE klavye yüksekliği: kabuk ACİL DURDUR'u da
  // klavyenin üstüne taşır (AppShell `altOrtu`, aynı kural) → tost klavyenin arkasında kalmaz, çubuğun üstünde durur.
  const altPay = typing.open ? typing.lift : bottomMenuSpace(responsive.isShort);
  // Çubuğun yeri yalnız çubuk çiziliyken boş bırakılır: çizilmediğinde ileti ekranın ortasında, basılacak düğmenin üstünde duruyordu.
  const stopBar = useFloatingStopHeight();
  const altBosluk = insets.bottom + altPay + STOP_BAR_GAP + (stopBar > 0 ? stopBar + STOP_BAR_GAP : 0);
  // 2.4.5 #3: sayfanın kendi durdurma düğmesi iletinin yerine denk gelirse ileti onun üstüne çıkar. `bant` bundan etkilenmez: ileti ölçülene
  // dek düğme örtülü sayılır ve yüzen ACİL DURDUR geri gelir. Sonucun karar düğmelerinin üstüne, pencerede başlığın altına da böyle kaçar.
  const boxRef = useRef<View | null>(null);
  const [lifted, setLifted] = useState<{ id: string; by: number } | null>(null);
  const phone = responsive.shellKind === "bottom";
  const lift = phone && toast && lifted?.id === toast.id ? lifted.by : 0; // altta yukarı, üstte aşağı
  const liftRef = useRef(lift);
  liftRef.current = lift;
  const toastId = phone ? toast?.id : undefined;
  useEffect(() => {
    if (!toastId) return undefined;
    let current = true;
    const measure = (node: Olculebilir) => new Promise<{ top: number; height: number }>((done) => node?.measureInWindow?.((_x, top, _w, height) => done({ top, height })));
    const avoid = [...(altta ? ownStopTargets() : []), ...toastAvoidTargets()];
    void Promise.all([measure(boxRef.current), ...avoid.map(measure)]).then(([box, ...found]) => {
      if (!current) return;
      const at = { top: box.top + (altta ? liftRef.current : -liftRef.current), height: box.height };
      setLifted({ id: toastId, by: altta ? liftOverStops(at, found, STOP_BAR_GAP, insets.top) : dropBelowRows(at, found, STOP_BAR_GAP, responsive.height) });
    });
    return () => { current = false; };
  }, [toastId, altta, altBosluk, tostYukseklik, insets.top, topWindow, responsive.height]); // pencere açılınca / kapanınca yeniden: soru, ileti dururken de gelebilir
  // YT-25: yan çevrik telefonda (ray) ve bilgisayarda açık pencerenin X'i iletinin yerine denk gelirse ileti onun solunda biter. Her yerleşimde
  // (`laidOut`) yeniden ölçülür: telefon uygulamasında ileti açılan pencerenin içine taşınır, X o anda yerini alır.
  const [laidOut, setLaidOut] = useState(0);
  const [shortened, setShortened] = useState<{ id: string; by: number } | null>(null);
  const besideId = !phone && topWindow !== null ? toast?.id : undefined;
  const shorter = besideId && shortened?.id === besideId ? shortened.by : 0;
  const shorterRef = useRef(shorter);
  shorterRef.current = shorter;
  useEffect(() => {
    if (!besideId) return undefined;
    let current = true;
    const measure = (node: Olculebilir) => new Promise<{ left: number; top: number; width: number; height: number }>((done) =>
      node?.measureInWindow?.((left, top, width, height) => done({ left, top, width, height })));
    void Promise.all([measure(boxRef.current), ...closeButtonTargets().map(measure)]).then(([box, ...found]) => {
      if (current) setShortened({ id: besideId, by: endBeforeClose({ ...box, width: box.width + shorterRef.current, height: box.height + RISE }, found, STOP_BAR_GAP, MIN_WIDTH) });
    });
    return () => { current = false; };
  }, [besideId, topWindow, laidOut, responsive.width, responsive.height]);
  const bant = toast && altta ? altBosluk + Math.max(tostYukseklik, s.toast.minHeight) : 0;
  const tone = toast ? TONES[toast.type] : null;
  // GK6 YENİ-3: bilgisayarda balon üst çubukta, ekranın adı ile düğmelerin arasında, sağa yaslı durur. Oraya iki satırda sığmayan ileti adın
  // sağından pencerenin kenarına yayılır: daracık balon aşağı uzayıp içeriğin tepesindeki Durdur'un üstüne inerdi. İkisi de adı örtmez.
  const [headerArea, setHeaderArea] = useState<HeaderToastArea | null>(null);
  const twoLines = headerArea ? 2 * (headerArea.width - 2 * s.toast.paddingHorizontal - s.icon.width - s.toast.gap) : 0;
  const inHeader = headerArea && toast
    && (headerArea.width >= s.toast.maxWidth || toast.message.length * s.message.fontSize * CHAR_WIDTH <= twoLines) ? headerArea : null;
  const place = inHeader
    ? { left: inHeader.left, top: inHeader.top, width: inHeader.width - shorter, minHeight: inHeader.height, alignItems: "flex-end" as const }
    : { ...(altta ? { bottom: altBosluk + lift } : { top: (headerArea?.top ?? insets.top) + STOP_BAR_GAP + lift }), left: headerArea?.left ?? Math.max(STOP_BAR_GAP, insets.left), right: Math.max(STOP_BAR_GAP, insets.right) + shorter };

  const content = toast && tone ? (
    // pointerEvents="box-none": konteyner tam genişlikte ve absolute konumlu; ayarlanmadığında
    // 3+ saniye boyunca altındaki AppShell başlık kontrollerini (profil çipi, bildirimler,
    // yeniden bağlan) dokunulmaz yapıyordu. Artık dokunuşlar konteynerin BOŞ alanından geçer.
    // [S5 adım 6] Konum güvenli alandan hesaplanır: rs(40) sabiti çentikli telefonda (inset 47-59)
    // toast'ı çentiğin ALTINA sokuyordu, yatayda ise sol/sağ çentik metni kırpıyordu. Yaylanma
    // hedefi de 20 → 0: eski değer toast'ı her açılışta 20 px aşağı bırakıyordu.
    // INC-A-1: gövde de `none` — tost bilgi verir, dokunuş ALMAZ; altında kalan ACİL DURDUR (ve her düğme) basılabilir kalır.
    <Animated.View
      ref={boxRef}
      pointerEvents="box-none"
      onLayout={(e) => {
        setTostYukseklik(e.nativeEvent.layout.height);
        setLaidOut((n) => n + 1);
      }}
      style={[
        s.place,
        WEB_LAYER,
        place,
        { opacity, transform: [{ translateY }] },
      ]}
    >
      <View
        pointerEvents="none"
        style={[s.toast, { borderColor: tone.edge }]}
        accessibilityRole="alert"
        accessibilityLiveRegion={toast.type === "error" ? "assertive" : "polite"}
      >
        <View style={s.fixed}><tone.Icon color={tone.symbol} size={s.icon.width} /></View>
        {/* DA-28: satır sınırı YOK — dördüncü satırdan sonrası (çoğu kez ne yapılacağı) kesiliyordu. Tost dokunuş almaz, altındaki düğme basılır. */}
        <Text style={s.message}>{withoutLeadingSymbol(toast.message)}</Text>
      </View>
    </Animated.View>
  ) : null;

  return (
    <ToastContext.Provider value={contextValue}>
      <ToastContentContext.Provider value={content}>
        <AltTostBandi.Provider value={bant}>
          <HeaderToastAreaContext.Provider value={setHeaderArea}>{children}</HeaderToastAreaContext.Provider>
        </AltTostBandi.Provider>
      </ToastContentContext.Provider>
      {inWindow ? null : <TopLayer>{content}</TopLayer>}
    </ToastContext.Provider>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // top / left / right çizimde verilir (güvenli alan · üst çubuktaki yer).
    place: { position: "absolute", alignItems: "center", justifyContent: "center", zIndex: 9999 },
    toast: {
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.md,
      maxWidth: d.layout.dialog,
      minHeight: d.control.min,
      paddingHorizontal: d.space.lg,
      paddingVertical: d.space.md,
      borderRadius: radius.panel,
      borderWidth: 1,
      backgroundColor: colors.surfaceAlt,
    },
    icon: { width: d.control.icon + 3 },
    fixed: { flexShrink: 0 }, // uzun cümlede simge ezilmesin
    // Balonun eni yazıdan gelir: bölünmeyen dosya yolu balonu ekrandan geniş yapıyordu (GK6 YENİ-6).
    message: { flexShrink: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600", ...WRAP_LONG_PART },
  });
