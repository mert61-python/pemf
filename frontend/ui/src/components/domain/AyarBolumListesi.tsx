// Author: mertaygn, cglrgrkn
/**
 * Telefonda Ayarlar'ın ana sayfası (tasarım s. 149): bölüm başına bir satır, altında o bölümün şu anki değeri. Dokununca bölüm kendi
 * sayfasında açılır; yan çevrik telefonda liste ikiye ayrılır (s. 162). Bölümler profile göre `config/access.ts` `ayarBolumleri` (TEK KAYNAK); bu bileşen yalnız çizer.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import type { AyarBolumu } from "@/config/access";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { columnRule, type Design } from "@/theme/design";

export interface SettingsEntry {
  key: AyarBolumu;
  label: string;
  /** Bölümün içine girmeden görülen değer; bilinmiyorsa yazılmaz. */
  value?: string;
  icon: ReactNode;
}

export function AyarBolumListesi({ entries, onSec }: { entries: readonly SettingsEntry[]; onSec: (b: AyarBolumu) => void }) {
  const s = useDesignStyles(createStyles);
  const half = columnRule(useResponsive()).low ? Math.ceil(entries.length / 2) : entries.length;
  const list = (part: readonly SettingsEntry[]) => (
    <Panel flush style={s.column}>
      <List>
        {part.map(({ key, label, value, icon }) => (
          <ListRow key={key} title={label} subtitle={value} icon={icon} chevron onPress={() => onSec(key)} testID={`ayar-bolum-${key}`} />
        ))}
      </List>
    </Panel>
  );
  return (
    <View style={s.columns} testID="ayar-bolum-listesi">
      {list(entries.slice(0, half))}
      {half < entries.length ? list(entries.slice(half)) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    columns: { flexDirection: "row", alignItems: "flex-start", gap: d.layout.gap },
    column: { flex: 1 },
  });
