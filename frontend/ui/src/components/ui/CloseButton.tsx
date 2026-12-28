// Author: mertaygn, cglrgrkn
import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { IconButton } from "@/components/ui/IconButton";
import { colors } from "@/theme/tokens";

/** Pencere, yaprak ve sağda açılan formun başlığındaki X. */
export function CloseButton({ onPress, testID }: { onPress: () => void; testID?: string }) {
  const { t } = useTranslation();
  return (
    <IconButton label={t("ortak.kapat")} onPress={onPress} testID={testID}>
      <X color={colors.textSecondary} size={22} />
    </IconButton>
  );
}
