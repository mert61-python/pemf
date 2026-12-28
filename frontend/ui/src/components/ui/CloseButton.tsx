// Author: mertaygn, cglrgrkn
import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { IconButton } from "@/components/ui/IconButton";
import { useDesign } from "@/hooks/useDesign";
import { colors } from "@/theme/tokens";

/** Pencere, yaprak ve sağda açılan formun başlığındaki X. */
export function CloseButton({ onPress, label, disabled, testID }: { onPress: () => void; disabled?: boolean; /** Neyi kapattığı ("Bildirimi kapat"); verilmezse "Kapat". */ label?: string; testID?: string }) {
  const { t } = useTranslation();
  const d = useDesign();
  return (
    <IconButton label={label ?? t("ortak.kapat")} onPress={onPress} disabled={disabled} testID={testID}>
      <X color={colors.textSecondary} size={d.control.icon + 3} />
    </IconButton>
  );
}
