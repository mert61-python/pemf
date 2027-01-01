// Author: mertaygn, cglrgrkn
/**
 * Üst çubuktaki cihaz durumu: "● Cihaz bağlı" · "Cihaz bağlı değil" · "Çevrimdışı". Dokununca bağlantı yenilenir. Dar üst çubukta yalnız nokta;
 * telefonda noktayı profil simgesi taşır. Durum her çizimde canlı veriden kurulur (veri geç gelirse kendiliğinden döner, S-242.5).
 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Unplug, WifiOff } from "lucide-react-native";
import { donanimRozetDurumu } from "@/components/domain/StmCompatBand";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { emitToast } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { cihazYok } from "@/utils/homeView";

export type DeviceState = "connected" | "attention" | "missing" | "offline" | "waiting";

/** `attention`: kart bağlı ama yazılımı uyumsuz / doğrulanamadı — nedenini `StmCompatBand` yazar. `waiting`: ilk canlı durum gelmedi. */
export function useDeviceState(): DeviceState {
  const { connectionQuality, haveRealData, snapshot } = useLiveData();
  if (connectionQuality === "offline") return "offline";
  const donanim = donanimRozetDurumu(snapshot);
  if (cihazYok({ wsConnected: true, donanim, kart: snapshot.stm, veriGeldi: haveRealData })) return "missing";
  if (haveRealData === false) return "waiting";
  return donanim === "error" || donanim === "warning" ? "attention" : "connected";
}

export function deviceStateText(t: TFunction, state: DeviceState): string {
  if (state === "offline") return t("kabuk.baglanti.cevrimdisi");
  if (state === "missing") return t("kabuk.baglanti.cihazYok");
  if (state === "waiting") return t("kabuk.baglanti.bekleniyor");
  return t("kabuk.baglanti.cihazBagli");
}

const DOT: Record<DeviceState, string> = {
  connected: colors.good, attention: colors.warn, missing: colors.warn, offline: colors.warn, waiting: colors.textTertiary,
};

export function DeviceDot({ state }: { state: DeviceState }) {
  const s = useDesignStyles(createStyles);
  return <View style={[s.dot, { backgroundColor: DOT[state] }]} testID={`device-dot-${state}`} />;
}

/** «Bağlantıyı yenile»: bağlantı zaten sağlamsa ekranda bir şey değişmez, basıldığı söylenir (YE-6). */
export function pressReconnect(t: TFunction, reconnect: () => void): void {
  reconnect();
  emitToast(t("kabuk.baglanti.yenileniyor"), "info");
}

export function DeviceStatus({ showText }: { showText: boolean }) {
  const { t } = useTranslation();
  const { reconnect } = useLiveData();
  const s = useDesignStyles(createStyles);
  const state = useDeviceState();
  const text = deviceStateText(t, state);
  const Icon = state === "offline" ? WifiOff : state === "missing" ? Unplug : null;
  return (
    <Pressable
      onPress={() => pressReconnect(t, reconnect)}
      style={s.button}
      accessibilityRole="button"
      accessibilityLabel={t("kabuk.baglanti.yenile")}
      accessibilityValue={{ text }}
      testID="kabuk-cihaz-durumu"
    >
      {Icon ? <Icon size={s.icon.width} color={colors.warn} /> : <DeviceDot state={state} />}
      {showText ? <Text style={[s.text, Icon ? s.textWarn : null]} numberOfLines={1}>{text}</Text> : null}
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: d.space.sm, minWidth: d.control.min, minHeight: d.control.min, paddingHorizontal: d.space.sm, borderRadius: radius.control },
    dot: { width: d.space.sm + 1, height: d.space.sm + 1, borderRadius: radius.pill },
    icon: { width: d.control.icon - 1 },
    text: { color: colors.textSecondary, fontSize: d.type.small + 1 },
    textWarn: { color: colors.warn },
  });
