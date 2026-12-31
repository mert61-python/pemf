// Author: mertaygn, cglrgrkn
/** Klinik rolünün seçimi: dört çip. Rolün neye izin verdiğini veri tabanı bilir, burada yazılmaz. */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { roleName, type RoleId } from "@/config/moduleCatalog";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function RoleChips({ roles, value, onChange, disabled, testID }: { roles: readonly RoleId[]; value: string; onChange: (role: RoleId) => void; disabled?: boolean; testID: string }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.group} testID={testID}>
      <Text style={s.title}>{t("ayarlar.ekip.rol")}</Text>
      <ChipRow>
        {roles.map((role) => (
          <Chip key={role} label={roleName(t, role)} active={role === value} disabled={disabled} onPress={() => onChange(role)} testID={`${testID}-${role}`} />
        ))}
      </ChipRow>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { gap: d.space.sm },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
  });
