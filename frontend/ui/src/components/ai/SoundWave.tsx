// Author: mertaygn, cglrgrkn
/** Seçilen / kaydedilen ses: dalgası, adı ve süresi. Dalga çözülemezse (telefon) simge + ad. */
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AudioLines } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { readWaveform, type Waveform } from "@/utils/waveform";

const BARS = 96;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

export function SoundWave({ source, name, onRead, testID }: { source: string | Blob; name: string; /** Ses çözülünce süresi (sn); çözülemezse null. */ onRead?: (seconds: number | null) => void; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const [read, setRead] = useState<{ source: string | Blob; wave: Waveform | null } | null>(null);
  useEffect(() => {
    let stale = false;
    void readWaveform(source, BARS).then((wave) => {
      if (stale) return;
      setRead({ source, wave });
      onRead?.(wave?.seconds ?? null);
    });
    return () => { stale = true; };
  }, [source, onRead]);
  const wave = read?.source === source ? read.wave : null;
  return (
    <View style={s.box} testID={testID}>
      {wave ? (
        <View style={s.wave} testID={testID ? `${testID}-bars` : undefined}>
          {wave.peaks.map((p, i) => <View key={i} style={[s.bar, { height: `${Math.max(3, Math.round(p * 100))}%` }]} />)}
        </View>
      ) : (
        <View style={s.wave}><AudioLines color={colors.data} size={s.icon.width} /></View>
      )}
      <View style={s.caption}>
        {wave ? <Text style={s.time}>0:00</Text> : null}
        <Text style={s.name}>{name}</Text>
        {wave ? <Text style={s.time}>{clock(wave.seconds)}</Text> : null}
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    box: { padding: d.space.lg, gap: d.space.md, borderRadius: radius.control, backgroundColor: colors.media },
    wave: { height: d.phone ? 120 : 200, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
    bar: { flex: 1, maxWidth: 6, borderRadius: 2, backgroundColor: colors.data },
    icon: { width: d.type.figure * 1.5 },
    caption: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: d.space.md },
    time: { color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
    name: { flexGrow: 1, flexShrink: 1, minWidth: 0, textAlign: "center", color: colors.text, fontSize: d.type.small, fontWeight: "500" },
  });
