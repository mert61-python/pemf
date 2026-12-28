// Author: mertaygn, cglrgrkn
import { PropsWithChildren } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

interface CardProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>;
  /** Tasarımda tek kart türü var; `glass` yalnız Karşılama ekranı yeni parçalara geçene dek kabul edilir, görünüşü değiştirmez. */
  variant?: "glass";
}

/**
 * Düz kart: panel rengi + 1 px çizgi, köşe 10; gölge ve parlaklık yok (tasarım s. 5). Yeni ekranda önce `Panel` (başlık şeridi, gövde, dip) ya da
 * çerçevesiz `Section` düşünülür: kart içinde kart kullanılmaz.
 */
export function Card({ children, style }: CardProps) {
  const s = useDesignStyles(createStyles);
  return <View style={[s.card, style]}>{children}</View>;
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    card: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.panel, padding: d.layout.pad },
  });
