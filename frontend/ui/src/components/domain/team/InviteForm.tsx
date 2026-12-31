// Author: mertaygn, cglrgrkn
/** Ekibe çağırma: e-posta + rol. Uygulama e-posta göndermez; yönetici kişiye kendisi haber verir (altında yazar). */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { UserPlus } from "lucide-react-native";
import { RoleChips } from "@/components/domain/team/RoleChips";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { TextField } from "@/components/ui/TextField";
import type { RoleId } from "@/config/moduleCatalog";
import { useDesignStyles } from "@/hooks/useDesign";
import { isEmailValid } from "@/services/authApi";
import type { Team } from "@/services/clinicTeam";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useAcikForm } from "@/tutorial/openForm";

export function InviteForm({ team, disabled, busy, onInvite }: {
  team: Team;
  disabled: boolean;
  busy: boolean;
  /** Olmadıysa nedeni döner; kutunun altında yazar. */
  onInvite: (email: string, role: RoleId) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleId>("veterinarian");
  const [error, setError] = useState<string>();
  useAcikForm(email.trim() !== ""); // yazılan adres sorulmadan silinmez
  const send = async () => {
    const address = email.trim().toLowerCase();
    if (!isEmailValid(address)) return setError(t("ayarlar.ekip.hata.eposta"));
    if (team.members.some((m) => m.email.toLowerCase() === address)) return setError(t("ayarlar.ekip.hata.zatenEkipte"));
    const failure = await onInvite(address, role);
    setError(failure ?? undefined);
    if (!failure) setEmail("");
  };
  return (
    <Panel title={t("ayarlar.ekip.cagir")} testID="ekip-cagir">
      <TextField
        label={t("ayarlar.ekip.eposta")} value={email} onChangeText={(v) => { setEmail(v); setError(undefined); }} error={error} editable={!disabled && !busy}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => void send()} testID="ekip-eposta"
      />
      <RoleChips roles={team.roles} value={role} onChange={setRole} disabled={disabled || busy} testID="ekip-cagri-rol" />
      <Text style={s.quiet}>{t("ayarlar.ekip.cagirNotu")}</Text>
      <View style={s.actions}>
        <Button icon={<UserPlus />} label={t("ayarlar.ekip.cagirDugme")} loading={busy} disabled={disabled} onPress={() => void send()} testID="ekip-cagir-dugme" />
      </View>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end" },
  });
