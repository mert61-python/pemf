// Author: mertaygn, cglrgrkn
/** Şifre kuralları, yazdıkça işaretlenir (tasarım s. 130): kayıt formu ve şifre değiştirme aynı listeyi gösterir. */
import { StyleSheet, Text, View } from "react-native";
import { Circle, CircleCheck } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { useDesignStyles } from "@/hooks/useDesign";
import { passwordChecks } from "@/services/authApi";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function PasswordRules({ password }: { password: string }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const checks = passwordChecks(password);
  return (
    <View style={s.rules}>
      <Rule ok={checks.length} label={t("giris.kural.enAz8")} />
      <Rule ok={checks.lower} label={t("giris.kural.kucukHarf")} />
      <Rule ok={checks.upper} label={t("giris.kural.buyukHarf")} />
      <Rule ok={checks.digit} label={t("giris.kural.rakam")} />
    </View>
  );
}

function Rule({ ok, label }: { ok: boolean; label: string }) {
  const s = useDesignStyles(createStyles);
  const Icon = ok ? CircleCheck : Circle;
  return (
    <View style={s.rule}>
      <Icon size={s.icon.width} color={ok ? colors.good : colors.textSecondary} />
      <Text style={[s.text, ok && s.textOk]}>{label}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    rules: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: d.space.lg, rowGap: d.space.md },
    // İkişer ikişer; sığmayan ad ikinci satıra iner.
    rule: { flexGrow: 1, flexShrink: 1, flexBasis: "40%", minWidth: d.space.xxl * 4, flexDirection: "row", alignItems: "center", gap: d.space.sm },
    icon: { width: d.type.body + 2 },
    text: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body },
    textOk: { color: colors.good },
  });
