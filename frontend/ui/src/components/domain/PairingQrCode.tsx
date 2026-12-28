// Author: mertaygn, cglrgrkn
/** DA-58: eşleştirme kodunun karekodu (cihazın kendi ekranı). Kod her eşleşmede değişir → çizim her zaman EKRANDAKİ kodun karekodudur. */
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { colors, radius, rs, spacing, typography } from "@/theme/tokens";
import { pairingQrMatrix, QR_SIZE } from "@/utils/pairingQr";

/** Standart en az 4 modül beyaz kenar ister; koyu zeminde bu olmadan kamera seçemez. */
const QUIET = 4;
const SIDE = QR_SIZE + 2 * QUIET;
/** Modül başına TAM 6 px: kesirli boyda modüllerin arasında açık çizgiler kalır. */
const PIXELS = SIDE * 6;

export function PairingQrCode({ code }: { code: string }) {
  const { t } = useTranslation();
  const matrix = pairingQrMatrix(code);
  if (!matrix) return null;
  const path = matrix.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c} ${r}h1v1h-1z` : ""))).join("");
  return (
    <View style={styles.row} testID="eslestirme-karekodu">
      <View style={styles.frame} accessible accessibilityRole="image" accessibilityLabel={t("ayarlar.eslestirme.karekodEtiketi")}>
        <Svg width={PIXELS} height={PIXELS} viewBox={`${-QUIET} ${-QUIET} ${SIDE} ${SIDE}`}>
          <Path d={path} fill="#000000" />
        </Svg>
      </View>
      <Text style={styles.hint}>{t("ayarlar.eslestirme.karekodYonerge")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md, marginVertical: spacing.xs },
  frame: { backgroundColor: "#ffffff", borderRadius: radius.md },
  hint: { flex: 1, minWidth: rs(160), color: colors.textMuted, fontSize: typography.caption },
});
