// Author: mertaygn, cglrgrkn
import { StyleSheet, View } from "react-native";
import { colors } from "@/theme/tokens";

/**
 * Uygulama zemini: düz renk. Eski renkli ışıma tasarımda yok; ad ve `intensity` kabuk ile Karşılama yeni parçalara geçene dek durur, etkisizdir.
 */
export function AuroraBackground(_props: { intensity?: number }) {
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ground]} testID="app-ground" />;
}

const styles = StyleSheet.create({ ground: { backgroundColor: colors.background } });
