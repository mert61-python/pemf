// Author: mertaygn, cglrgrkn
import { useState } from "react";
import { Platform, StyleSheet, Switch, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

interface ToggleProps {
  value: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
  testID?: string;
}

/** Aç / kapa anahtarı (tasarım s. 5, 23): açıkken sarı. Neyi açtığı yanındaki satırda yazar; `label` ekran okuyucu içindir. */
export function Toggle({ value, onChange, label, disabled, testID }: ToggleProps) {
  const s = useDesignStyles(createStyles);
  const [focused, setFocused] = useState(false);
  if (Platform.OS !== "web") {
    return (
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.controlLine, true: colors.accent }}
        thumbColor={value ? colors.onAccent : colors.text}
        ios_backgroundColor={colors.controlLine}
        accessibilityLabel={label}
        testID={testID}
      />
    );
  }
  // Tarayıcının anahtarı tasarımdaki gibi biçimlenemez: çizim bizim, üstündeki saydam gerçek anahtar basılır (klavye ve ekran okuyucu onu görür).
  return (
    <View style={s.box}>
      <View style={[s.track, value && s.trackOn, disabled && s.trackDisabled, focused && s.trackFocused]}>
        <View style={[s.thumb, value && s.thumbOn]} />
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} testID={testID} style={s.control}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
    </View>
  );
}

/** Çizilen anahtarın boyu; basılan alan `control.min`. */
const trackHeight = (d: Design) => Math.round(d.control.min * 0.64);

const createStyles = (d: Design) =>
  StyleSheet.create({
    box: { width: trackHeight(d) + 20, height: d.control.min, justifyContent: "center", overflow: "hidden" },
    track: { height: trackHeight(d), borderRadius: radius.pill, borderWidth: 2, borderColor: colors.controlLine, justifyContent: "center", alignItems: "flex-start", paddingHorizontal: 3 },
    trackOn: { backgroundColor: colors.accent, borderColor: colors.accent, alignItems: "flex-end" },
    trackDisabled: { opacity: 0.5 },
    trackFocused: { borderColor: colors.text },
    thumb: { width: trackHeight(d) - 10, height: trackHeight(d) - 10, borderRadius: radius.pill, backgroundColor: colors.textSecondary },
    thumbOn: { backgroundColor: colors.onAccent },
    control: { position: "absolute", right: 0, height: d.control.min, opacity: 0 },
  });
