// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — İLK AÇILIŞ ÖNERİSİ (senaryo §1 şart 5): profil seçildikten sonra tek kart "2 dakikalık tanıtım? [Başla] [Sonra]".
 * Yalnız oynatılacak bölüm varken, bu profilde hiçbir bölüm görülmemişken ve öneri kapatılmamışken (profil başına kayıt). GERÇEK kart
 * sürerken / mandal kuruluyken [Başla] SOLUK + nedeni ("Seans bitince açılır") — tanıtım açılmaz (şart 2, kabul (3)). [Başla] ilk açılış
 * olduğu için DIL-3 dil sorusuyla başlar. Yeri: ilk açılış sırasının TEK yeri `PemfApp` (UX-020 → bu kart).
 */
import { StyleSheet, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { GraduationCap } from "lucide-react-native";

import { Button } from "@/components/ui/Button";
import { LaunchNotice } from "@/components/ui/LaunchNotice";
import { useDesignStyles } from "@/hooks/useDesign";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function TanitimOnerisi() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const o = useOgretici();
  if (!o || !o.oneriGoster) return null;
  return (
    <LaunchNotice
      icon={<GraduationCap />}
      title={t("ogretici.oneri.baslik")}
      text={t("ogretici.oneri.aciklama")}
      dismiss={{ label: t("ogretici.oneri.sonra"), onPress: o.oneriyiKapat, testID: "ogretici-oneri-sonra" }}
      action={
        <Button label={t("ogretici.oneri.basla")} variant="secondary" size="sm" disabled={!!o.engel} testID="ogretici-oneri-basla"
          onPress={() => o.baslat(undefined, { ilkAcilis: true })} />
      }
      testID="ogretici-oneri"
    >
      {o.engel ? <Text style={s.reason} testID="ogretici-oneri-engel">{engelMetni(t, o.engel)}</Text> : null}
    </LaunchNotice>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    reason: { color: colors.warn, fontSize: d.type.small },
  });
