// Author: mertaygn, cglrgrkn
import { useWindowDimensions } from "react-native";

/**
 * DA-50: telefonun yazı boyu uygulama açıkken büyütülünce menü ve düğme yazıları eski ölçülerine göre kesiliyordu (yeniden açınca düzeliyordu).
 * Dönen değer `<Text key={…}>` olarak verilir: yazı boyu değişince yazı yeniden kurulur ve yeniden ölçülür. Ekranın durumu korunur.
 */
export function useFontScaleKey(): string {
  return `font-${useWindowDimensions().fontScale}`;
}
