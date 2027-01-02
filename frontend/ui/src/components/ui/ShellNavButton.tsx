// Author: mertaygn, cglrgrkn
/**
 * Kabuk menüsünün düğmesi: kenar çubuğunda satır, rayda ve telefonun alt menüsünde simge + altında ad. Rota düğmesi de "Çıkış Yap" da budur.
 */
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ChevronDown, ChevronRight, Lock, type LucideIcon } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { LockedItem } from "@/hooks/useLock";
import { BAR_MIN_SCALE, RAIL_MIN_FONT } from "@/hooks/useNavLabelFit";
import { useStopPress } from "@/hooks/useStopPress";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Menünün yeri sabittir: telefonun yazısı 2 katına çıkınca «Seans» bile sığmıyordu. Adın tamamını ekran okuyucu söyler. */
const NARROW_MAX_ZOOM = 1.3;

export interface ShellNavButtonProps {
  /** Ekran okuyucuya giden TAM ad. */
  label: string;
  /** Ekranda görünen ad (kısaltılmış olabilir). */
  text?: string;
  icon: LucideIcon;
  active: boolean;
  place: "sidebar" | "rail" | "bottom";
  /** UX-072: açılır grup düğmesi ("Daha Fazla") — açık / kapalı ekran okuyucuya söylenir. */
  expanded?: boolean;
  /** UX-072: "Daha Fazla" grubunun öğesi, kenar çubuğunda içeri kayık. */
  nested?: boolean;
  /** Telefonun alt çubuğu ve ray, tarayıcı (`useNavLabelFit`): yazının küçülme oranı ve adın sözcük ortasından bölünmemesi. */
  fit?: { scale: number; whole: boolean };
  /** Bu hesapta kapalı: gri; kilit simgesi kenar çubuğunda sağda, ötekilerde simgenin yerinde. Basınca nedeni söylenir. */
  locked?: LockedItem | null;
  onPress: () => void;
  /** SHP-13 KAPI: kalıcı gezinme kimliği (`menu-<rota>`) — ekran taraması ve öğretici menü ADINA bağlanmaz. */
  testID: string;
}

export function ShellNavButton({ label, text = label, icon, active, place, expanded, nested, fit, locked, onPress, testID }: ShellNavButtonProps) {
  const s = useDesignStyles(createStyles);
  const side = place === "sidebar";
  const { fontScale } = useWindowDimensions();
  const onWeb = Platform.OS === "web";
  // DA-50: büyük yazıda tek sözcük ortadan bölünüyordu ("Hayvanları / m") → alt menüde ve rayda tek satırda kalır, sığana dek küçülür.
  const oneWord = !/\s/.test(text);
  const shrinks = !side && !onWeb && oneWord;
  // Sistem oranı büyütülmüş yazıdan hesaplar: rayın alt sınırı (px) ona çevrilir.
  const minScale = place === "rail" ? Math.min(1, RAIL_MIN_FONT / (s.stackedLabel.fontSize * Math.min(fontScale, NARROW_MAX_ZOOM))) : BAR_MIN_SCALE;
  // Web yazıyı küçültmez: 320 px'te yer daralınca yalnız iki sözcüklü adlar daralır (zaten iki satırdır). Tek sözcük HİÇ daralmaz: 0,1 px
  // eksilince tarayıcı onu ortadan bölüyordu («Hastala / r»).
  const web = place === "bottom" && onWeb;
  const rigid = web && oneWord;
  const Icon = locked && !side ? Lock : icon;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  // Savrulan sayfada tarayıcı ilk dokunuşu «kaymayı durdur» sayar, alt menü açılmazdı (40 denemede 20) → durdurma düğmelerinin basış yolu.
  const press = useStopPress(locked ? locked.explain : onPress, web);
  return (
    <Pressable
      accessibilityLabel={locked ? locked.named(label) : label}
      accessibilityHint={locked?.text}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? { selected: active } : { selected: active, expanded }}
      aria-current={active ? "page" : undefined}
      {...press}
      testID={testID}
      style={[side ? s.row : [s.stacked, place === "rail" ? s.railItem : s.bottomItem, onWeb && fit?.whole && s.whole, rigid && s.rigid], nested && side && s.nested, active && s.active]}
    >
      {active && place !== "bottom" ? <View style={s.marker} pointerEvents="none" /> : null}
      <Icon size={s.icon.width} color={locked ? colors.textTertiary : active ? colors.accent : colors.textSecondary} />
      {/* SHP-13 e + SHP-20 + BG72: ad iki satıra iner, kesilmez ("Daha Fa…", "Experiment (AI …"). */}
      <Text
        style={[
          side ? s.rowLabel : s.stackedLabel, active && s.activeLabel, locked && s.lockedLabel,
          onWeb && fit ? { fontSize: s.stackedLabel.fontSize * fit.scale } : null,
        ]}
        numberOfLines={shrinks ? 1 : 2}
        adjustsFontSizeToFit={shrinks}
        minimumFontScale={minScale}
        maxFontSizeMultiplier={side ? undefined : NARROW_MAX_ZOOM}
      >
        {text}
      </Text>
      {side && locked ? <Lock size={s.icon.width} color={colors.textTertiary} /> : null}
      {side && expanded !== undefined ? <Chevron size={s.icon.width} color={colors.textTertiary} /> : null}
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.input, paddingVertical: d.space.xs, paddingHorizontal: d.space.md, borderRadius: radius.control },
    nested: { marginLeft: d.space.lg },
    stacked: { alignItems: "center", justifyContent: "center", borderRadius: radius.control, gap: d.space.xs, minWidth: d.control.min },
    railItem: { alignSelf: "stretch", minHeight: d.control.row - d.space.sm, paddingVertical: d.space.xs, paddingHorizontal: d.space.xs },
    // DA-43 (INC-E-40 (3)): eşit yuvada İngilizce "Experiment" sözcük ortasından bölünüyordu → yuva adının eni kadar, artan yer eşit paylaşılır.
    bottomItem: { flexBasis: "auto", flexGrow: 1, flexShrink: 1, minHeight: d.control.main, paddingHorizontal: 2 },
    rigid: { flexShrink: 0 },
    whole: { minWidth: "min-content" as unknown as number }, // yalnız web; `ViewStyle` bu değeri tanımaz
    active: { backgroundColor: colors.surfaceSelected },
    marker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: colors.accent },
    icon: { width: d.control.icon },
    rowLabel: { flex: 1, flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500" },
    stackedLabel: { color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500", textAlign: "center" },
    activeLabel: { color: colors.text, fontWeight: "600" },
    lockedLabel: { color: colors.textTertiary },
  });
