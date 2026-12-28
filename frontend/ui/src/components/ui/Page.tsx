// Author: mertaygn, cglrgrkn
/**
 * Page — her ekranın kabı (tasarım, "Düzen"). Ekran kendi `maxWidth`ini YAZMAZ; genişlik ve sütun kararı burada verilir.
 *
 *   <Page>…paneller…</Page>                                 // tek sütun, en çok 1640 px
 *   <Page side={<ResultPanel … />}>…</Page>                 // sağda 440 px sütun; yer yoksa altta tek sütun
 *   <Page width="reading">…</Page>                          // form / ayar: satırlar 900 px'i geçmez
 *
 * Kenar boşluğu, kaydırma ve ACİL DURDUR kabuğundur (`AppShell`): Page içeriğin genişliğini kabuğun ÖLÇTÜĞÜ alandan okur.
 */
import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";

export interface PageProps {
  children: ReactNode;
  /** Sağ sütun: sonuç, ne yapılacağı, sağda açılan form. */
  side?: ReactNode;
  /** Tek sütuna inince yan sütun ÜSTTE mi (ör. açılan form)? Varsayılan altta. */
  sideFirst?: boolean;
  width?: "full" | "reading";
  testID?: string;
}

export function Page({ children, side, sideFirst, width = "full", testID }: PageProps) {
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  if (!side) return <View style={[s.page, width === "reading" && s.reading]} testID={testID}>{children}</View>;
  const beside = contentWidth >= SIDE_BY_SIDE_MIN;
  const aside = <View style={beside ? s.side : s.stacked} testID={testID ? `${testID}-side` : undefined}>{side}</View>;
  return (
    <View style={[s.page, beside && s.columns]} testID={testID}>
      {!beside && sideFirst ? aside : null}
      <View style={beside ? s.main : s.stacked}>{children}</View>
      {beside || !sideFirst ? aside : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    page: { width: "100%", maxWidth: d.layout.max, alignSelf: "center", gap: d.layout.gap },
    // Form / ayar sütunu ekranın SOLUNDAN başlar: ortalansa menüden kopuk, her ekranda başka sol kenar olurdu.
    reading: { maxWidth: d.layout.reading, alignSelf: "flex-start" },
    columns: { flexDirection: "row", alignItems: "flex-start" },
    main: { flex: 1, minWidth: 0, gap: d.layout.gap },
    side: { width: d.layout.side, maxWidth: "45%", gap: d.layout.gap },
    stacked: { gap: d.layout.gap },
  });
