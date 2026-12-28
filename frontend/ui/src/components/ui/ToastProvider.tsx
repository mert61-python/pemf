// Author: mertaygn, cglrgrkn
import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useCallback, useMemo } from "react";
import { StyleSheet, Text, View, Animated, AccessibilityInfo } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckCircle, AlertCircle, Info } from "lucide-react-native";
import { colors, radius, spacing, typography, rs, touch } from "@/theme/tokens";
import { useResponsive } from "@/hooks/useResponsive";
import { useKeyboard } from "@/hooks/useKeyboard";
import { setToastHandler } from "@/services/toastBridge";
import { AltTostBandi } from "@/components/ui/altTostBandi";
import { tanitimDeposu, useTanitimDurumu } from "@/ogretici/tanitimKarti";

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

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // UX-107 (telefon): tost başlığın TAMAMINI 4 sn örtüyordu (zil / dişli / profil dokunulamıyordu) → alt menü kabuğunda ALTTA, alt
  // menünün ve yüzen ACİL DURDUR yerinin üstünde (çubuğu örtmez). Masaüstü / rayda (alt menü yok) üstte kalır.
  const responsive = useResponsive();
  const altta = responsive.shellKind === "bottom";
  const klavye = useKeyboard();
  // INC-A-1 (G5K-GY-1): altta giriş / çıkış kayması tost ile ACİL DURDUR çubuğu arasındaki boşluğu (spacing.md) AŞMAZ — +20 tostu
  // çubuğun üst ≈ 8 px'ine bindiriyordu.
  const kayma = altta ? spacing.md : -20;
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
  const currentTypeRef = useRef<ToastType | null>(null);

  // Unmount'ta bekleyen gizleme-zamanlayıcısını temizle (iptal-edilmeyen setTimeout sızıntısı önle).
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  // YÜKSEK fix: showToast STABİL referans olmalı. Eskiden her render'da yeniden yaratılıyordu → tüm
  // useToast tüketicileri render + [showToast] bağımlılıklı effect'ler yeniden çalışırdı. En tehlikelisi:
  // AiHubScreen otonom AI-Pro tedavi effect'i showToast'ı deps'ten ÇIKARMAK zorunda kalmıştı (yoksa her
  // toast otonom tedaviyi YENİDEN BAŞLATIRDI). useCallback([]) ile artık deps'e güvenle eklenebilir.
  const showToast = useCallback((message: string, type: ToastType = "info"): boolean => {
    // DÜŞÜK fix: aktif bir HATA toast'ı görünürken daha düşük öncelikli (info/success) yeni toast onu
    // EZMESİN → kritik medikal uyarı yutulmaz. (Yeni bir HATA her zaman gösterilir + ezer.)
    if (currentTypeRef.current === "error" && type !== "error") return false;
    currentTypeRef.current = type;
    const newToast = { id: Math.random().toString(), message, type, nesil: tanitimDeposu.durum().nesil };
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
      ]).start(({ finished }) => { if (finished) { setToast(null); currentTypeRef.current = null; } });
    }, tostSuresi(message));
    return true;
  }, []); // yalnız stable ref'lere (opacity/translateY/hideTimer) + setToast'a kapanır → bağımlılık yok

  // F-6: service katmanı (apiClient) toast gönderebilsin diye handler'ı kaydet.
  useEffect(() => {
    setToastHandler(showToast);
    return () => setToastHandler(null);
  }, [showToast]);

  const contextValue = useMemo(() => ({ showToast }), [showToast]);
  // INC-A-2: klavye açıkken (APK kenardan kenara — pencere DARALMAZ) alt menü payının YERİNE klavye yüksekliği: kabuk ACİL DURDUR'u da
  // klavyenin üstüne taşır (AppShell `altOrtu`, aynı kural) → tost klavyenin arkasında kalmaz, çubuğun üstünde durur.
  const altPay = klavye.acik ? klavye.yukseklik : responsive.isShort ? rs(60) : rs(76);
  const altBosluk = insets.bottom + altPay + Math.max(touch.min, rs(52)) + 2 * spacing.md;
  const bant = toast && altta ? altBosluk + Math.max(tostYukseklik, touch.min) : 0;

  return (
    <ToastContext.Provider value={contextValue}>
      <AltTostBandi.Provider value={bant}>{children}</AltTostBandi.Provider>
      {toast && (
        // pointerEvents="box-none": konteyner tam genişlikte ve absolute konumlu; ayarlanmadığında
        // 3+ saniye boyunca altındaki AppShell başlık kontrollerini (profil çipi, bildirimler,
        // yeniden bağlan) dokunulmaz yapıyordu. Artık dokunuşlar konteynerin BOŞ alanından geçer.
        // [S5 adım 6] Konum güvenli alandan hesaplanır: rs(40) sabiti çentikli telefonda (inset 47-59)
        // toast'ı çentiğin ALTINA sokuyordu, yatayda ise sol/sağ çentik metni kırpıyordu. Yaylanma
        // hedefi de 20 → 0: eski değer toast'ı her açılışta 20 px aşağı bırakıyordu.
        // INC-A-1: gövde de `none` — tost bilgi verir, dokunuş ALMAZ; altında kalan ACİL DURDUR (ve her düğme) basılabilir kalır.
        <Animated.View
          pointerEvents="box-none"
          onLayout={(e) => setTostYukseklik(e.nativeEvent.layout.height)}
          style={[
            styles.toastContainer,
            {
              ...(altta ? { bottom: altBosluk } : { top: insets.top + spacing.md }),
              left: Math.max(spacing.md, insets.left),
              right: Math.max(spacing.md, insets.right),
            },
            { opacity, transform: [{ translateY }] },
          ]}
        >
          <View
            pointerEvents="none"
            style={[styles.toast, styles[toast.type]]}
            accessibilityRole="alert"
            accessibilityLiveRegion={toast.type === "error" ? "assertive" : "polite"}
          >
            {toast.type === "success" && <CheckCircle color={colors.white} size={20} />}
            {toast.type === "error" && <AlertCircle color={colors.white} size={20} />}
            {toast.type === "info" && <Info color={colors.white} size={20} />}
            {/* DA-28: satır sınırı YOK — dördüncü satırdan sonrası (çoğu kez ne yapılacağı) kesiliyordu. Tost dokunuş almaz, altındaki düğme basılır. */}
            <Text style={styles.message}>{toast.message}</Text>
          </View>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastContainer: {
    position: "absolute",
    // top/left/right inline verilir (güvenli alan) — bkz. render.
    alignItems: "center",
    zIndex: 9999
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: rs(480),
    alignSelf: "center",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    gap: spacing.md,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: rs(0), height: rs(4) },
    elevation: 5
  },
  success: { backgroundColor: colors.success },
  error: { backgroundColor: colors.danger },
  info: { backgroundColor: colors.primary },
  message: {
    flexShrink: 1,
    color: colors.white,
    fontSize: typography.body,
    fontWeight: "700"
  }
});
