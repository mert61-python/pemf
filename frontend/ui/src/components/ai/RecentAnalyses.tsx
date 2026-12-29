// Author: mertaygn, cglrgrkn
/** "Boncuk · son analiz" yan paneli ve araştırmanın "Son analizler" listesi (tasarım s. 43, 48, 95). Kayıt yoksa hiçbir şey çizilmez. */
import { StyleSheet, Text, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { recordSummary } from "@/utils/analysisRecord";
import type { AnalizKaydi } from "@/utils/lastResult";
import { tarihMetni, tarihSaatMetni } from "@/utils/dateFormat";
import { nameText } from "@/utils/removedValue";

export interface ModuleName { label: string; icon: LucideIcon }
/** Kayıttaki modül kimliği → ekrandaki kısa adı ve simgesi; tanınmayan (eski) modülde kaydın kendi adı kullanılır. */
export type ModuleLookup = (moduleId: string | null | undefined) => ModuleName | undefined;

const nameOf = (k: AnalizKaydi, lookup: ModuleLookup): string => lookup(k.module_id)?.label ?? k.module_label ?? k.module_id ?? "";

export function PatientAnalysesPanel({ title, records, lookup, testID }: { title: string; records: AnalizKaydi[]; lookup: ModuleLookup; testID?: string }) {
  const s = useDesignStyles(createStyles);
  if (!records.length) return null;
  return (
    <Panel title={title} testID={testID}>
      <List>
        {records.map((k, i) => (
          <View key={k.id ?? i} style={s.record}>
            <Text style={s.when}>{[k.created_at ? tarihMetni(k.created_at) : "", nameOf(k, lookup)].filter(Boolean).join(" · ")}</Text>
            <Text style={s.summary}>{recordSummary(k)}</Text>
          </View>
        ))}
      </List>
    </Panel>
  );
}

export function RecentAnalysesList({ title, allLabel, onAll, records, lookup, testID }: {
  title: string; allLabel: string; onAll: () => void; records: AnalizKaydi[]; lookup: ModuleLookup; testID?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  if (!records.length) return null;
  return (
    <Panel title={title} flush testID={testID} action={<Button variant="link" size="sm" label={allLabel} onPress={onAll} />}>
      <List>
        {records.map((k, i) => {
          const Icon = lookup(k.module_id)?.icon;
          return (
            <ListRow
              key={k.id ?? i}
              title={nameOf(k, lookup)}
              subtitle={[nameText(t, k.patient_name), recordSummary(k)].filter(Boolean).join(" · ")}
              icon={Icon ? <Icon /> : undefined}
              meta={k.created_at ? <Text style={s.date}>{tarihSaatMetni(k.created_at)}</Text> : undefined}
            />
          );
        })}
      </List>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    record: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: d.space.lg, rowGap: 2, paddingVertical: d.space.md },
    when: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.body - 1 },
    summary: { flexShrink: 1, marginLeft: "auto", textAlign: "right", color: colors.text, fontSize: d.type.body - 1, fontWeight: "600" },
    date: { color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
  });
