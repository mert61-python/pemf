// Author: mertaygn, cglrgrkn
/**
 * Telefonda Ayarlar'ın ana sayfası (tasarım s. 149): bölüm başına bir satır, altında o bölümün şu anki değeri. Dokununca bölüm kendi
 * sayfasında açılır. Bölümler profile göre `config/access.ts` `ayarBolumleri` (TEK KAYNAK); bu bileşen yalnız çizer.
 */
import type { ReactNode } from "react";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import type { AyarBolumu } from "@/config/access";

export interface SettingsEntry {
  key: AyarBolumu;
  label: string;
  /** Bölümün içine girmeden görülen değer; bilinmiyorsa yazılmaz. */
  value?: string;
  icon: ReactNode;
}

export function AyarBolumListesi({ entries, onSec }: { entries: readonly SettingsEntry[]; onSec: (b: AyarBolumu) => void }) {
  return (
    <Panel flush testID="ayar-bolum-listesi">
      <List>
        {entries.map(({ key, label, value, icon }) => (
          <ListRow key={key} title={label} subtitle={value} icon={icon} chevron onPress={() => onSec(key)} testID={`ayar-bolum-${key}`} />
        ))}
      </List>
    </Panel>
  );
}
