// Author: mertaygn, cglrgrkn
/**
 * Button — uygulamanın TEK düğmesi (tasarım s. 5).
 *
 *   primary        sarı dolu; ekranda bir tane (Seans başlat, Kaydet)
 *   secondary      çerçeveli (Dosya seç, İptal)
 *   ghost          çerçevesiz (üst çubuk)
 *   link           sarı yazı (Tümü)
 *   danger         kırmızı dolu; yalnız geri alınamaz işin ONAYI
 *   dangerOutline  kırmızı kenar; o işi başlatan düğme (Sil)
 *
 * KAPALI düğme soluklaştırılmaz: gri zeminde okunur yazı. Nedeni belliyse `disabledReason` ile yanında yazar.
 * KİLİTLİ düğme (`locked`) kapalı gibi görünür, simgesi kilittir; basılınca işini yapmaz, nedenini söyler.
 * Simge rengi çağırandan gelmez, düğme kendi yazı rengini verir (`tintIcon`).
 */
import { ReactNode, useRef } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Lock } from "lucide-react-native";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useStopPress } from "@/hooks/useStopPress";
import type { LockedItem } from "@/hooks/useLock";
import type { Design } from "@/theme/design";
import { colors, motion, radius } from "@/theme/tokens";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "link" | "danger" | "dangerOutline";
type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  label: string;
  /** Sesli okumada etiketten farklı ad (aynı adlı düğmeler ayrılsın); verilmezse etiket. */
  accessibilityLabel?: string;
  /** Basınca ne olacağı; kapalı düğmede yerini `disabledReason` alır. */
  accessibilityHint?: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  /** sm: satır içi, her türde en küçük yükseklik · md: tasarımın yüksekliği · lg: her türde asıl düğme yüksekliği. */
  size?: ButtonSize;
  onPress?: () => void;
  disabled?: boolean;
  /** Kapalıyken düğmenin yanında yazan neden ("Önce hasta seçin"). */
  disabledReason?: string;
  loading?: boolean;
  /** Bu hesapta kapalı (`ModuleRequired`). Durduran düğmede ve süren işte yok sayılır. */
  locked?: LockedItem | null;
  /** Durdurma düğmesi: istek sürerken de basılır, art arda basışların hiçbiri yutulmaz (idempotent STOP). */
  urgent?: boolean;
  /** Cihazı, seansı ya da bobini durduran düğme: sayfa kendi kendine kayarken de basılır (`useStopPress`). `urgent` olanda zaten açık. */
  stops?: boolean;
  /** Bir bölümü açıp kapatan düğme: açık mı? */
  expanded?: boolean;
  /** Bulunduğu kabın genişliğini doldurur. */
  block?: boolean;
  /** Satırdaki öteki `grow` düğmelerle genişliği eşit paylaşır. */
  grow?: boolean;
  /** Çerçeve rengi; uyarı şeridi içindeki düğmeye kendisi verir (`Notice`). */
  edgeColor?: string;
  testID?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const BUTTON_TEXT_COLOR: Record<ButtonVariant, string> = {
  primary: colors.onAccent,
  secondary: colors.text,
  ghost: colors.text,
  link: colors.accent,
  danger: colors.onStop,
  dangerOutline: colors.dangerText,
};

export function Button({
  label, accessibilityLabel, accessibilityHint, icon, variant = "primary", size = "md", onPress, disabled: disabledProp, disabledReason, loading, locked, urgent, stops, expanded, block, grow, edgeColor, testID,
}: ButtonProps) {
  const s = useDesignStyles(createStyles);
  // DÜŞÜK fix: çift-tık koruması — tıbbi "Başlat/Uygula/Sil" hızlı çift-dokunuşta iki kez tetiklenmesin.
  const lastPressRef = useRef(0);
  const lastFnRef = useRef<typeof onPress>(undefined);
  // Satır-içi ok fonksiyonlarında kimlik her render değiştiğinden, eylem kimliği için etiket de tutulur.
  const lastLabelRef = useRef<string | undefined>(undefined);
  const scale = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReducedMotion();
  const largeText = useWindowDimensions().fontScale > 1.3; // büyük yazıda uzun ad dar telefonda iki satıra sığmaz

  const lock = urgent || stops || loading ? null : locked;
  const disabled = disabledProp && !lock; // kilitli düğme her zaman basılır: nedenini söyler
  const muted = disabled || !!lock;
  const inactive = disabled || (loading && !urgent);
  const color = muted ? colors.textSecondary : BUTTON_TEXT_COLOR[variant];
  const symbol = lock ? <Lock /> : icon;
  const framed = variant !== "ghost" && variant !== "link";
  const tall = size === "lg" || (size === "md" && variant === "primary");
  const reason = disabled ? disabledReason : undefined;

  const springTo = (toValue: number) => {
    // #118: "hareketi azalt" açıkken bas-küçülme animasyonunu atla (statik).
    if (reduceMotion) { scale.setValue(1); return; }
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      damping: motion.spring.damping,
      stiffness: motion.spring.stiffness,
      mass: motion.spring.mass,
    }).start();
  };

  const handlePress = () => {
    const now = Date.now();
    // #120: çift-tık guard'ı YALNIZ AYNI eylem için (idempotent submit). onPress KİMLİĞİ değiştiyse
    // (toggle-stili buton: Başlat↔Durdur aynı instance'ta) ikinci dokunuşu YUTMA.
    //
    // DÜZELTME: kimlik testi tek başına, guard'ı çağrı yerlerinin ÇOĞUNDA tamamen etkisiz
    // bırakıyordu — `onPress={() => analyzeImage()}` gibi satır-içi ok fonksiyonları her render'da
    // YENİ referans üretir, dolayısıyla `onPress === lastFnRef.current` asla doğru olmaz ve
    // koruma hiç devreye girmezdi. Artık ETİKET de karşılaştırılır: aynı etiketli buton (yani
    // kullanıcı için aynı eylem) 400ms içinde iki kez ateşlenmez; toggle butonlarda etiket
    // değiştiğinden (Başlat↔Durdur) ikinci dokunuş yine YUTULMAZ.
    const sameAction = onPress === lastFnRef.current || label === lastLabelRef.current;
    const since = now - lastPressRef.current; // saat geriye alınırsa eksi olur: düğme o süre boyunca kilitli kalmasın
    if (!urgent && sameAction && since >= 0 && since < 400) return;
    lastPressRef.current = now;
    lastFnRef.current = onPress;
    lastLabelRef.current = label;
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPress?.();
  };
  const press = useStopPress(lock ? lock.explain : handlePress, !!(urgent || stops) && !inactive);

  const button = (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={lock ? lock.named(accessibilityLabel ?? label) : accessibilityLabel ?? label}
      accessibilityHint={lock?.text ?? reason ?? accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading, expanded }}
      disabled={inactive}
      {...press}
      onPressIn={() => springTo(motion.pressScale)}
      onPressOut={() => springTo(1)}
      testID={testID}
      style={[
        s.base,
        s[variant],
        variant === "link" && expanded !== undefined && s.expander,
        tall && s.tall,
        size === "lg" && variant === "secondary" && !icon && s.dismiss,
        block && s.block,
        grow && s.grow,
        edgeColor !== undefined && { borderColor: edgeColor },
        muted && framed && s.disabled,
        { transform: [{ scale }] },
      ]}
    >
      {loading ? <ActivityIndicator color={color} size="small" /> : symbol ? <View style={s.icon}>{tintIcon(symbol, color, s.iconBox.width)}</View> : null}
      {/* [S2/S6] Yan yana iki düğmede etiket kırpılıyordu: flexShrink + sığdırma. BG25: sığmayan etiket üç noktayla kesilmez,
          ikinci satıra, yazı 1,3 katından büyükse üçüncü satıra iner. Tarayıcı `adjustsFontSizeToFit` uygulamaz: orada satır sınırı yok. */}
      <Text
        style={[s.label, size === "lg" && s.largeLabel, variant === "primary" && !muted && s.primaryLabel, size === "sm" && s.smallLabel, variant === "link" && s.linkLabel, { color }]}
        numberOfLines={Platform.OS === "web" ? undefined : largeText ? 3 : 2}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );

  if (!reason) return button;
  return (
    <View style={s.withReason}>
      {button}
      <Text style={s.reason}>{reason}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    base: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: d.space.sm,
      minHeight: d.control.min,
      minWidth: d.control.min,
      maxWidth: "100%", // uzun ad kabından taşmaz, ikinci satıra iner
      paddingVertical: d.space.xs,
      paddingHorizontal: d.space.lg,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: "transparent",
    },
    tall: { minHeight: d.control.main, minWidth: d.control.main },
    // Pencere / form altındaki "Vazgeç", "Kapat" (tasarım s. 32, 65, 69): kısa yazılı düğme daralmaz.
    dismiss: { minWidth: d.control.main * 2 + d.space.lg },
    block: { alignSelf: "stretch", width: "100%" },
    grow: { flex: 1 },
    primary: { backgroundColor: colors.accent, borderColor: colors.accent },
    secondary: { borderColor: colors.controlLine },
    ghost: { paddingHorizontal: d.space.md },
    link: { paddingHorizontal: d.space.sm },
    // Aç / kapa bağlantısının oku, altında açılan alanın sol kenarıyla hizalı (tasarım s. 9, 24). Eksi kenar boşluğuyla DEĞİL: kabı o kadar
    // dar ölçülür, `maxWidth` yazıyı ikinci satıra indirirdi (GK6 YENİ-B21).
    expander: { paddingLeft: 0, borderLeftWidth: 0 },
    danger: { backgroundColor: colors.stop, borderColor: colors.stop },
    dangerOutline: { borderColor: colors.dangerLine },
    disabled: { backgroundColor: colors.surfaceAlt, borderColor: colors.line },
    icon: { alignItems: "center", justifyContent: "center" },
    iconBox: { width: d.control.icon },
    label: { fontSize: d.type.body, fontWeight: "600", flexShrink: 1, textAlign: "center" },
    largeLabel: { fontSize: d.type.body + 1 },
    primaryLabel: { fontSize: d.type.body + 1, fontWeight: "700" },
    smallLabel: { fontSize: d.type.body - 1 },
    linkLabel: { textAlign: "left" },
    withReason: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    reason: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
  });
