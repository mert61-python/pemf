// Author: mertaygn, cglrgrkn
/** Ekip üyesine ne açılacağı: kliniğin tamamı, seçtiklerim ya da hiçbiri. «Tamamı» kliniğin sonradan alacaklarını da kapsar, «hiçbiri» hiçbir şeyi. */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { CheckRow, Segmented } from "@/components/ai/OptionControls";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Grant } from "@/services/clinicTeam";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export interface GrantDraft {
  kind: "all" | "custom" | "none";
  /** İşaretliler; kip değişse de unutulmaz. Klinikte şu an kapalı olanlar da burada durur: kliniğe geri gelince kişide de açılır. */
  picked: string[];
}
export const draftOf = (grant: Grant): GrantDraft => ({ kind: grant === null ? "all" : grant.length ? "custom" : "none", picked: grant ?? [] });
export const grantOf = ({ kind, picked }: GrantDraft): Grant => (kind === "all" ? null : kind === "none" ? [] : picked);

export function GrantChoice({ title, note, options, nameOf, draft, onChange, disabled, testID }: {
  title: string;
  note?: string;
  /** Klinikte açık olanlar. */
  options: readonly string[];
  /** Tanınmayan kod için `null`: yazılmaz ama kaydederken korunur. */
  nameOf: (code: string) => string | null;
  draft: GrantDraft;
  onChange: (next: GrantDraft) => void;
  disabled?: boolean;
  testID: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { kind, picked } = draft;
  const named = (codes: readonly string[]) => codes.flatMap((code) => {
    const name = nameOf(code);
    return name ? [{ code, name }] : [];
  });
  const kept = named(picked.filter((code) => !options.includes(code)));
  return (
    <View style={s.group} testID={testID}>
      <Text style={s.title} accessibilityRole="header">{title}</Text>
      {note ? <Text style={s.quiet}>{note}</Text> : null}
      <Segmented
        value={kind} accessibilityLabel={title} disabled={disabled} onChange={(next) => onChange({ kind: next, picked })}
        items={[
          { key: "all", label: t("ayarlar.ekip.hepsi"), testID: `${testID}-all` },
          { key: "custom", label: t("ayarlar.ekip.secilenler"), testID: `${testID}-custom` },
          { key: "none", label: t("ayarlar.ekip.hicbiri"), testID: `${testID}-none` },
        ]}
      />
      {kind === "custom" ? (
        <View>
          {named(options).map(({ code, name }) => (
            <CheckRow
              key={code} label={name} checked={picked.includes(code)} disabled={disabled} testID={`${testID}-${code}`}
              onChange={(on) => onChange({ kind, picked: on ? [...picked, code] : picked.filter((x) => x !== code) })}
            />
          ))}
          {kept.length ? <Text style={s.quiet} testID={`${testID}-kapali`}>{t("ayarlar.ekip.kapaliKalan", { adlar: kept.map((k) => k.name).join(", ") })}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { gap: d.space.sm },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
  });
