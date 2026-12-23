// Author: mertaygn, cglrgrkn
/**
 * KABİN SERVİSİ (istem 136B G5b-3b, B1 İDEAL — UX-094 · UX-095 · UX1b envanteri "SERVİS EKRANINA 26"): kurulum yapan / teknik destek
 * işleri günlük AI Pro ekranından ÇIKAR, bu pencerede durur — işaret ayrıntısı + "İşaretleri denetle", cetvelle doğrulama, elle (eski)
 * kalibrasyon, "Kalibre etmeden devam et" (KARAR 3: Servis'e taşınır, KALDIRILMAZ), kalibrasyonu taşıma (dışa / içe aktar), kabin kimliği,
 * kamera oynama geçmişi. Yeni ROTA YOK (pencere; kabin kalibrasyonu kartından açılır) · Y190: kamera SEÇİMİ Ayarlar'a girmez (AI Pro'da).
 * İçerik kartın kendisidir (durum, istekler, iletiler kartta — tek kaynak); bu bileşen yalnız pencere kabuğu: başlık, kimin işi, kapat.
 */
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";

import { IconButton } from "@/components/ui/IconButton";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { colors, rf, rs, spacing } from "@/theme/tokens";

export function KabinServisi({ visible, onKapat, children }: { visible: boolean; onKapat: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <ScrollableModalCard
      visible={visible}
      onRequestClose={onKapat}
      onBackdropPress={onKapat}
      maxWidth={rs(640)}
      testID="kabin-servisi"
      accessibilityLabel={t("ai.kalibrasyon.servis.baslik")}
      contentStyle={s.icerik}
      header={
        <View style={s.bas}>
          <View style={s.basMetin}>
            <Text style={s.baslik}>{t("ai.kalibrasyon.servis.baslik")}</Text>
            <Text style={s.kim}>{t("ai.kalibrasyon.servis.kim")}</Text>
          </View>
          <IconButton label={t("ortak.kapat")} onPress={onKapat} testID="kabin-servisi-kapat">
            <X size={rs(20)} color={colors.textMuted} />
          </IconButton>
        </View>
      }
    >
      {children}
    </ScrollableModalCard>
  );
}

const s = StyleSheet.create({
  icerik: { gap: spacing.sm, paddingBottom: spacing.sm },
  bas: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  basMetin: { flex: 1 },
  baslik: { color: colors.text, fontSize: rf(17), fontWeight: "800" },
  kim: { color: colors.textMuted, fontSize: rf(12) },
});
