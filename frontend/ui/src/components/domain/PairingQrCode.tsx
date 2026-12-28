// Author: mertaygn, cglrgrkn
/** DA-58: eşleştirme kodunun karekodu (cihazın kendi ekranı). Kod her eşleşmede değişir → çizim her zaman EKRANDAKİ kodun karekodudur. */
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { colors, radius } from "@/theme/tokens";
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
    <View style={styles.frame} accessible accessibilityRole="image" accessibilityLabel={t("ayarlar.eslestirme.karekodEtiketi")} testID="eslestirme-karekodu">
      <Svg width={PIXELS} height={PIXELS} viewBox={`${-QUIET} ${-QUIET} ${SIDE} ${SIDE}`}>
        <Path d={path} fill={colors.codeInk} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { backgroundColor: colors.codePaper, borderRadius: radius.control },
});
