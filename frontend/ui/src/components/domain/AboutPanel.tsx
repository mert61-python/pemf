// Author: mertaygn, cglrgrkn
/**
 * Hakkında (tasarım s. 64, 150): ürün, sürüm ve üretici künyesi. Tıbbi cihaz yazılımında kullanıcı hangi tüzel kişiye ulaşacağını bilmelidir;
 * bilgiler sitedekiyle aynı kaynaktan (`FIRMA`). Destek ararken ilk sorulan sürümdür (DA-59). Telefonda bu panel kendi sayfasındadır ve
 * adı üst çubukta yazar; `device`: altında kartın yazılımı ve cihaz kimliği de yazar.
 */
import { Image, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useBoardFirmwareText } from "@/components/domain/SystemInfoPanel";
import { List } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { ValueRow } from "@/components/ui/ValueRow";
import { copyrightYear, FIRMA } from "@/config/company";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { appVersion } from "@/services/updates";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

const LOGO = require("../../../assets/icon.png");

export function AboutPanel({ device }: { device: boolean }) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const version = appVersion();
  // Etiket numarasından ayrılmaz ve kendi içinde bölünmez ("Tax ID (VKN): …").
  const labelled = (label: string, value: string) => label.replace(/ /g, "\u00a0") + value;
  return (
    <>
      <Panel title={d.phone ? undefined : t("ayarlar.hakkinda.baslik")}>
        <View style={s.product}>
          <Image source={LOGO} style={s.logo} resizeMode="contain" accessible={false} />
          <View style={s.words}>
            <Text style={s.name}>{FIRMA.urun}</Text>
            {version ? <Text style={s.line} selectable testID="uygulama-surumu">{t("ayarlar.hakkinda.surum", { surum: version })}</Text> : null}
          </View>
        </View>
        <View style={s.lines}>
          <Text style={s.line}>{FIRMA.unvan}</Text>
          <Text style={s.line}>{FIRMA.adres}</Text>
          {/* Her bilgi kendi satırında: yan yana yazılınca dar sütunda ve İngilizcede «·» satır sonunda boşta kalıyordu. */}
          <Text style={s.line}>{labelled(t("ayarlar.hakkinda.tel"), FIRMA.tel)}</Text>
          <Text style={s.line}>{FIRMA.eposta}</Text>
          <Text style={s.line}>{labelled(t("ayarlar.hakkinda.mersis"), FIRMA.mersis)}</Text>
          <Text style={s.line}>{labelled(t("ayarlar.hakkinda.vkn"), FIRMA.vkn)}</Text>
          <Text style={s.line}>© {copyrightYear()} {FIRMA.kisaUnvan}</Text>
        </View>
      </Panel>
      {device ? <DeviceIdentity /> : null}
    </>
  );
}

function DeviceIdentity() {
  const { t } = useTranslation();
  const { snapshot } = useLiveData();
  return (
    <Panel testID="hakkinda-cihaz">
      <List>
        <ValueRow label={t("ayarlar.sistemBilgi.kartYazilimi")} value={useBoardFirmwareText()} />
        <ValueRow label={t("ayarlar.sistemBilgi.cihazId")} value={snapshot.system?.deviceId ?? "—"} />
      </List>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    product: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    logo: { width: d.control.main, height: d.control.main, borderRadius: radius.control },
    words: { flex: 1, minWidth: 0 },
    name: { color: colors.text, fontSize: d.type.row, fontWeight: "700" },
    lines: { gap: 2 },
    line: { color: colors.textSecondary, fontSize: d.type.small },
  });
