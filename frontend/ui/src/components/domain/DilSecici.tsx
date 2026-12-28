/**
 * Kompakt dil seçici "Türkçe | English" (Y184, sahip 2026-10-22) — profil seçim (karşılama, Çıkış'ın yanında) ve giriş ekranlarında;
 * oturum açmadan / profil seçmeden de dil değişsin. Ayarlar'daki "Dil / Language" kartıyla AYNI kayıt (`useDilSecimi` → AsyncStorage
 * `pemf.dil`, cihaz düzeyi, hesaptan / profilden bağımsız — Y161); seçim anında bütün ekran yeniden çizilir. İngilizce bayrağı
 * kapalıyken HİÇ çizilmez (`dilSecimiGorunur`). Dil adları kendi dillerinde (okuyamadığı dilde kalan kullanıcı da bulsun).
 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { dilSecimiGorunur, type Dil } from "@/i18n";
import { useDilSecimi } from "@/components/domain/DilSecimKarti";

export function DilSecici({ short = false }: {
  /** Dar üst çubukta dilin adı yerine kodu yazar (TR | EN); ekran okuyucu adı duyar. */
  short?: boolean;
}) {
  const { t } = useTranslation();
  const { etkin, sec } = useDilSecimi();
  const s = useDesignStyles(createStyles);
  if (!dilSecimiGorunur()) return null;

  const secenek = (d: Dil, etiket: string) => (
    <Pressable
      key={d}
      style={[s.option, etkin === d && s.selected]}
      onPress={() => void sec(d)}
      accessibilityRole="button"
      accessibilityState={{ selected: etkin === d }}
      accessibilityLabel={etiket}
      testID={`dil-secici-${d}`}
    >
      <Text style={[s.text, etkin === d && s.textSelected]}>{short ? d.toUpperCase() : etiket}</Text>
    </Pressable>
  );

  return (
    <View style={s.group} accessibilityLabel={t("ayarlar.dil.baslik")} testID="dil-secici">
      {secenek("tr", t("ayarlar.dil.secenekTr"))}
      {secenek("en", t("ayarlar.dil.secenekEn"))}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    group: { flexDirection: "row", padding: d.space.xs, gap: d.space.xs, borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface },
    option: { minHeight: d.control.min, paddingHorizontal: d.space.lg, borderRadius: radius.control, alignItems: "center", justifyContent: "center" },
    selected: { backgroundColor: colors.surfaceSelected },
    text: { color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500" },
    textSelected: { color: colors.text, fontWeight: "600" },
  });
