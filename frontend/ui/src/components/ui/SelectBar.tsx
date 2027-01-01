// Author: mertaygn
/**
 * SEÇİM ÇUBUĞU — toplu işlem kipindeki üst şerit (tasarım s. 15).
 * ================================================================
 * "N kayıt seçildi · Tümünü Seç · Seçimi Temizle · Seçimi Kapat". Seans geçmişi, yapay zekâ geçmişi ve hasta listesi AYNI şeridi
 * kullanır (bkz. `useMultiPick`) → iki ekranda iki farklı toplu-silme deneyimi doğmaz. Sil düğmesi geniş ekranda sağdaki `SelectionPanel`de,
 * dar ekranda şeridin içindedir.
 *
 * ⚠️ SİL DÜĞMESİ SEÇİM BOŞKEN DEVRE DIŞI: aktif bırakmak, "sil"e basan operatöre hiçbir şey
 * olmadığını düşündürür ve ikinci kez basmasına yol açardı — ikinci basış, bu arada bir kayıt
 * seçilmişse gerçekten siler.
 */
import { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Trash2, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { List, ListRow } from "@/components/ui/ListRow";
import { TOOLBAR_COMPACT } from "@/components/ui/ListToolbar";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

interface DeleteProps {
  seciliSayi: number;
  onSil: () => void;
  siliniyor?: boolean;
  silEtiketi?: string;
  testID?: string;
}

/** Silmeyi BAŞLATAN düğme; geri alınamaz onay sorusu çağırandadır. */
function DeleteSelectedButton({ seciliSayi, onSil, siliniyor = false, silEtiketi, testID, block }: DeleteProps & { block?: boolean }) {
  const { t } = useTranslation();
  const silMetni = silEtiketi ?? t("kabuk.secim.seciliSil");
  return (
    <Button
      label={seciliSayi === 0 ? silMetni : `${silMetni} (${seciliSayi})`}
      icon={<Trash2 />}
      variant="dangerOutline"
      onPress={onSil}
      disabled={seciliSayi === 0}
      loading={siliniyor}
      locked={useLock()({ permission: "record.delete" })}
      block={block}
      testID={`${testID}-sil`}
    />
  );
}

export function SelectBar({
  seciliSayi,
  hepsiSecili,
  onTumunuSec,
  onTemizle,
  onSil,
  onVazgec,
  siliniyor,
  silEtiketi,
  silPanelde = false,
  gizliSayi = 0,
  children,
  testID,
}: DeleteProps & {
  testID: string;
  hepsiSecili: boolean;
  onTumunuSec: () => void;
  onTemizle: () => void;
  onVazgec: () => void;
  /** Sil düğmesi sağdaki `SelectionPanel`de. */
  silPanelde?: boolean;
  /**
   * EKRANA YÜKLENMEMİŞ / GÖSTERİLMEMİŞ kayıt sayısı (0 = hepsi ekranda).
   *
   * ⚠️ NEDEN VAR (denetim 2026-09-12): "Tümünü Seç" adına rağmen YALNIZ ekranda olanları
   * seçer — ki bu doğrudur (görmediğiniz kayıt silinemez, bkz. `useMultiPick` hayalet
   * seçim). Ama adı "Tümünü" olan bir düğme 200 kayıtlık listede 60'ını seçince operatör
   * bunu FARK ETMİYOR. Sayı biliniyorsa açıkça söylenir.
   */
  gizliSayi?: number;
  /** Ekranın seçilenlerle yaptığı kendi işi ("Dışa aktar"): varsa başlık yalnız "silmek için" demez. Seçime bakmayan silme burada DURMAZ: `DeleteAllRow`. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const compact = useResponsive().contentWidth < TOOLBAR_COMPACT;
  const bosSecim = seciliSayi === 0;
  const kapat = t("hasta.liste.secimiKapat");
  const sayac = (
    <View style={s.counter}>
      <Text style={s.count} testID={`${testID}-sayac`}>
        {!bosSecim ? t("kabuk.secim.seciliSayisi", { count: seciliSayi }) : children ? t("kabuk.secim.kayitSecin") : t("kabuk.secim.silmekIcinSecin")}
      </Text>
      {gizliSayi > 0 ? (
        <Text style={s.hiddenNote} testID={`${testID}-gizli`}>
          {t("kabuk.secim.gizliSayisi", { count: gizliSayi })}
        </Text>
      ) : null}
    </View>
  );
  return (
    <View style={s.bar} testID={testID}>
      {compact ? (
        // Telefonda kapatma sayacın yanında X: düğmeler listeyi ekranın altına itmesin.
        <View style={s.counterRow}>
          {sayac}
          <CloseButton label={kapat} onPress={onVazgec} testID={`${testID}-vazgec`} />
        </View>
      ) : sayac}
      <View style={s.buttons} testID={`${testID}-dugmeler`}>
        <Button
          label={hepsiSecili ? t("kabuk.secim.secimiTemizle") : t("kabuk.secim.tumunuSec")}
          variant="secondary"
          onPress={hepsiSecili ? onTemizle : onTumunuSec}
          testID={`${testID}-tumunu`}
        />
        {!hepsiSecili && !bosSecim && !compact ? (
          <Button label={t("kabuk.secim.secimiTemizle")} variant="secondary" onPress={onTemizle} testID={`${testID}-temizle`} />
        ) : null}
        {compact ? null : <Button label={kapat} icon={<X />} variant="secondary" onPress={onVazgec} testID={`${testID}-vazgec`} />}
        {silPanelde ? null : (
          // Uzun silme etiketi satırdan geniş kalırsa kendi içinde iki satıra iner (BG25).
          <View style={s.shrink}>
            <DeleteSelectedButton seciliSayi={seciliSayi} onSil={onSil} siliniyor={siliniyor} silEtiketi={silEtiketi} testID={testID} />
          </View>
        )}
        {children}
      </View>
    </View>
  );
}

/**
 * Seçime BAKMADAN hepsini silen düğme. Seçim çubuğundayken adı da yeri de "seçtiklerimin tümü" gibi okunuyordu; listenin altında durur ve
 * neyi sileceği solunda yazar. Geri alınamaz onay sorusu çağırandadır.
 */
export function DeleteAllRow({ hint, label, accessibilityLabel, onPress, loading, testID }: {
  hint: string; label: string; accessibilityLabel?: string; onPress: () => void; loading?: boolean; testID: string;
}) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.deleteAll} testID={`${testID}-satiri`}>
      <Text style={[s.hiddenNote, s.deleteAllHint]}>{hint}</Text>
      <Button
        label={label}
        accessibilityLabel={accessibilityLabel}
        icon={<Trash2 />}
        variant="dangerOutline"
        onPress={onPress}
        loading={loading}
        locked={useLock()({ permission: "record.delete" })}
        testID={testID}
      />
    </View>
  );
}

export interface SelectedItem { key: string; title: string; subtitle?: string; icon?: ReactNode }

/** Geniş ekranda sağ sütun: seçilen kayıtların adları ve silme düğmesi — neyin silineceği basmadan önce görünür. */
export function SelectionPanel({ items, testID = "secim-cubugu", ...sil }: DeleteProps & { items: SelectedItem[] }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  return (
    <Panel
      title={t("kabuk.secim.secilenler")}
      flush
      pinFooter // çok kayıt seçilince silme düğmesi ekranın altında kalmasın (2.4.5 #36)
      testID={`${testID}-panel`}
      footer={
        <View style={s.panelFooter}>
          <DeleteSelectedButton {...sil} testID={testID} block />
          <Text style={s.hiddenNote}>{t("kabuk.secim.onayNotu")}</Text>
        </View>
      }
    >
      {items.length === 0 ? (
        <Text style={s.empty}>{t("kabuk.secim.silmekIcinSecin")}</Text>
      ) : (
        <List>
          {items.map(({ key, title, subtitle, icon }) => <ListRow key={key} title={title} subtitle={subtitle} icon={icon} />)}
        </List>
      )}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: d.space.md,
      paddingVertical: d.space.sm,
      paddingHorizontal: d.space.lg,
      borderRadius: radius.panel,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.surface,
    },
    counterRow: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: d.space.sm },
    counter: { flexShrink: 1, gap: 2 },
    count: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    hiddenNote: { color: colors.textSecondary, fontSize: d.type.small },
    // BG25: `flexShrink` yokken satır kabından geniş kalıyor, sarmıyordu → telefonda "Seçili Hastaları Sil (60)" ekranın dışına taşıyordu.
    buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm, flexShrink: 1, maxWidth: "100%" },
    shrink: { flexShrink: 1, maxWidth: "100%" },
    panelFooter: { flex: 1, gap: d.space.sm },
    deleteAll: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: d.space.md,
      marginTop: d.space.lg,
      paddingTop: d.space.lg,
      borderTopWidth: 1,
      borderTopColor: colors.line,
    },
    deleteAllHint: { flex: 1, minWidth: 200 },
    empty: { color: colors.textSecondary, fontSize: d.type.body, padding: d.layout.pad },
  });
