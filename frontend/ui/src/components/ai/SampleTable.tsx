// Author: mertaygn, cglrgrkn
/** Örnek başına bir satırlık sonuç tablosu (tasarım s. 105): ad · hüküm · sayılar. Telefonda sayılar adın altına, kendi adlarıyla iner. */
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { List } from "@/components/ui/ListRow";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export interface SampleRow {
  key: string;
  name: string;
  verdict: { label: string; tone: BadgeTone; icon: ReactNode };
  /** Üçüncü sütundan başlayarak. */
  values: string[];
  /** Satırın altında tam genişlikte. */
  extra?: ReactNode;
}

export function SampleTable({ columns, rows, testID }: { columns: string[]; rows: SampleRow[]; testID?: string }) {
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const valueNames = columns.slice(2);
  return (
    <List testID={testID}>
      {phone ? null : <View style={s.line}>{columns.map((c, i) => <Text key={c} style={[s.head, i > 1 && s.right]}>{c}</Text>)}</View>}
      {rows.map(({ key, name, verdict, values, extra }) => {
        const named = values.map((v, i) => `${valueNames[i]} ${v}`);
        return (
          <View key={key} style={s.row}>
            <View style={s.line} accessible accessibilityLabel={[name, verdict.label, ...named].join(" · ")}>
              <Text style={s.name}>{name}</Text>
              <View style={phone ? null : s.cell}><Badge {...verdict} /></View>
              {phone ? null : values.map((v, i) => <Text key={valueNames[i]} style={s.value}>{v}</Text>)}
            </View>
            {phone ? <Text style={s.head}>{named.join(" · ")}</Text> : null}
            {extra}
          </View>
        );
      })}
    </List>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { gap: d.space.xs, paddingVertical: d.space.md },
    line: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.type.small * 2 },
    cell: { flex: 1.3 },
    head: { flex: 1, color: colors.textSecondary, fontSize: d.type.small, fontWeight: "500" },
    right: { textAlign: "right" },
    name: { flex: 1.3, minWidth: 0, color: colors.text, fontSize: d.type.body - 1, fontWeight: "600" },
    value: { flex: 1, textAlign: "right", color: colors.text, fontSize: d.type.body - 1, fontWeight: "600", fontVariant: ["tabular-nums"] },
  });
