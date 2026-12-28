// Author: mertaygn, cglrgrkn
import { Platform, Switch } from "react-native";
import { colors } from "@/theme/tokens";

/** Web'de açık anahtarın topuzu ayrı özellikten okunur; RN türlerinde yoktur. */
const WEB_THUMB = Platform.OS === "web" ? ({ activeThumbColor: colors.onAccent } as object) : null;

/** Aç / kapa anahtarı (tasarım s. 5, 23): açıkken sarı. Neyi açtığı yanındaki satırda yazar; `label` ekran okuyucu içindir. */
export function Toggle({ value, onChange, label, disabled, testID }: {
  value: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean; testID?: string;
}) {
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
      {...WEB_THUMB}
    />
  );
}
