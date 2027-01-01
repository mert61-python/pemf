// Author: mertaygn, cglrgrkn
import { useRef } from "react";
import { View } from "react-native";
import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { IconButton } from "@/components/ui/IconButton";
import { useClosesWindow } from "@/components/ui/ownStops";
import { useDesign } from "@/hooks/useDesign";
import { colors } from "@/theme/tokens";

/** Pencere, yaprak ve sağda açılan formun başlığındaki X. */
export function CloseButton({ onPress, label, disabled, testID }: { onPress: () => void; disabled?: boolean; /** Neyi kapattığı ("Bildirimi kapat"); verilmezse "Kapat". */ label?: string; testID?: string }) {
  const { t } = useTranslation();
  const d = useDesign();
  const box = useRef<View>(null);
  useClosesWindow(box);
  return (
    <View ref={box} collapsable={false}>
      <IconButton label={label ?? t("ortak.kapat")} onPress={onPress} disabled={disabled} testID={testID}>
        <X color={colors.textSecondary} size={d.control.icon + 3} />
      </IconButton>
    </View>
  );
}
