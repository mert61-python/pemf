// Author: mertaygn, cglrgrkn
/** Telefondaki güncelleme şeritlerinin düğmeleri: "Güncelle" ve kapat. İki şerit de (`MobileUpdateBanner`, `SurumFarkiBanner`) aynısını kullanır. */
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";

export function UpdateBandActions({ version, installOpened, onUpdate, closeLabel, onClose }: {
  version: string;
  /** Kurulum bir kez açıldıysa ikinci dokunuş İNDİRMEZ (dosya diskte tam), yükleyiciyi yeniden açar → düğme "Kur" der. */
  installOpened: boolean;
  onUpdate: () => void;
  closeLabel: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <Button size="sm" label={installOpened ? t("guncelleme.kur") : t("guncelleme.guncelle")}
        accessibilityLabel={t("guncelleme.indirKurEtiketi", { version })} onPress={onUpdate} />
      <CloseButton onPress={onClose} label={closeLabel} />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 8 } });
