// Author: mertaygn, cglrgrkn
/**
 * SHP-23 §1 şart 5 (INC-A-58 (2)) — "Tanıtımlar" listesi: bu profilin bu cihazdaki bölümleri; görülenler işaretli, dokununca oynatılır.
 * Profil menüsünden ve "?" düğmesinden açılır. Gerçek kart çalışırken telefonda pencere kapanır (INC-D-68: RN Modal kabuğun ACİL
 * DURDUR'unu örter) — tanıtım zaten açılamaz. Kısa ekranda liste kayar, X her zaman görünür (`ScrollableModalCard`, INC-A-69 (6)).
 */
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { CircleCheck, CirclePlay, GraduationCap } from "lucide-react-native";

import { List, ListRow } from "@/components/ui/ListRow";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { useDesignStyles } from "@/hooks/useDesign";
import { useSurusteKapananPencere } from "@/hooks/useSurusteKapananPencere";
import { engelMetni } from "@/ogretici/engelMetni";
import { useOgretici } from "@/ogretici/OgreticiContext";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function TanitimlarPenceresi({ acik, onKapat }: { acik: boolean; onKapat: () => void }) {
  const { t } = useTranslation();
  const o = useOgretici();
  const s = useDesignStyles(createStyles);
  const goster = useSurusteKapananPencere(acik, onKapat);
  if (!o) return null;
  return (
    <ScrollableModalCard visible={goster} onRequestClose={onKapat} onBackdropPress={onKapat} align="auto" testID="ogretici-liste"
      title={t("ogretici.liste.baslik")} icon={<GraduationCap />} onClose={onKapat} closeTestID="ogretici-liste-kapat">
      <Text style={[s.quiet, o.engel && s.blocked]}>{o.engel ? engelMetni(t, o.engel) : t("ogretici.liste.aciklama")}</Text>
      <View style={s.list}>
        <List>
          {o.bolumler.map((b) => {
            const seen = o.goruldu.includes(b.id);
            const Icon = seen ? CircleCheck : CirclePlay;
            return (
              <ListRow key={b.id} title={b.baslik()} leading={<Icon color={seen ? colors.good : colors.textSecondary} size={s.icon.width} />}
                meta={seen ? <Text style={s.quiet}>{t("ogretici.liste.izlendi")}</Text> : null} chevron disabled={!!o.engel}
                accessibilityLabel={seen ? t("ogretici.liste.goruldu", { ad: b.baslik() }) : b.baslik()} testID={`ogretici-liste-${b.id}`}
                onPress={() => {
                  onKapat();
                  o.baslat(b.id);
                }} />
            );
          })}
        </List>
      </View>
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    blocked: { color: colors.warn },
    icon: { width: d.control.icon + 3 },
    // Satırlar pencerenin yazısıyla aynı sol kenardan başlar.
    list: { marginHorizontal: -d.layout.pad },
  });
