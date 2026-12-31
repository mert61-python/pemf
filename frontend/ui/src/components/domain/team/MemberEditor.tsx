// Author: mertaygn, cglrgrkn
/** Ekip listesinde kişinin satırı altında açılan düzenleme: rol, modüller, analizler; ekipten çıkarma. Kaydedene dek hiçbir şey değişmez. */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check, UserMinus } from "lucide-react-native";
import { draftOf, GrantChoice, grantOf, type GrantDraft } from "@/components/domain/team/GrantChoice";
import { RoleChips } from "@/components/domain/team/RoleChips";
import { Button } from "@/components/ui/Button";
import { LockReason } from "@/components/ui/LockReason";
import { MODULE_IDS, moduleName, partName } from "@/config/moduleCatalog";
import { useDesignStyles } from "@/hooks/useDesign";
import { sameRights, type Team, type TeamMember } from "@/services/clinicTeam";
import type { Design } from "@/theme/design";
import { useAcikForm } from "@/tutorial/openForm";

const empty = (draft: GrantDraft): boolean => draft.kind === "custom" && draft.picked.length === 0;

export function MemberEditor({ team, member, disabled, busy, onSave, onRemove, onCancel }: {
  team: Team;
  member: TeamMember;
  /** İnternet yok. */
  disabled: boolean;
  busy: "save" | "remove" | null;
  onSave: (next: Pick<TeamMember, "role" | "modules" | "parts">) => void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [role, setRole] = useState(member.role);
  const [modules, setModules] = useState(() => draftOf(member.modules));
  const [parts, setParts] = useState(() => draftOf(member.parts));
  const next = { role, modules: grantOf(modules), parts: grantOf(parts) };
  useAcikForm(!sameRights(next, member)); // kaydedilmemiş değişiklik sorulmadan silinmez
  const off = disabled || busy !== null;
  const incomplete = empty(modules) || empty(parts);
  const moduleNameOf = (code: string) => { const id = MODULE_IDS.find((m) => m === code); return id ? moduleName(t, id) : null; };
  return (
    <View style={s.editor} testID="ekip-duzenle">
      <RoleChips roles={team.roles} value={role} onChange={setRole} disabled={off} testID="ekip-rol" />
      <GrantChoice title={t("ayarlar.ekip.moduller")} note={t("ayarlar.ekip.modulNotu")} options={team.modules} nameOf={moduleNameOf} draft={modules} onChange={setModules} disabled={off} testID="ekip-moduller" />
      <GrantChoice title={t("ayarlar.ekip.analizler")} options={team.parts} nameOf={(code) => partName(t, code)} draft={parts} onChange={setParts} disabled={off} testID="ekip-analizler" />
      {/* Neden düğmenin yanında değil üstünde: dar telefonda düğmeyi ekranın dışına itiyordu. */}
      {incomplete ? <LockReason text={t("ayarlar.ekip.enAzBir")} testID="ekip-eksik" /> : null}
      <View style={s.actions}>
        <View style={s.remove}>
          <Button variant="dangerOutline" icon={<UserMinus />} label={t("ayarlar.ekip.cikar")} disabled={off} loading={busy === "remove"} onPress={onRemove} testID="ekip-cikar" />
        </View>
        <Button variant="secondary" label={t("ortak.vazgec")} disabled={busy !== null} onPress={onCancel} testID="ekip-vazgec" />
        <Button
          icon={<Check />} label={t("ayarlar.ekip.kaydet")} loading={busy === "save"} disabled={off || incomplete}
          onPress={() => onSave(next)} testID="ekip-kaydet"
        />
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    editor: { gap: d.space.lg, paddingHorizontal: d.layout.pad, paddingTop: d.space.sm, paddingBottom: d.space.lg },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: d.space.md },
    remove: { maxWidth: "100%", marginRight: "auto" },
  });
