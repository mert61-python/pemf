// Author: mertaygn, cglrgrkn
/**
 * Page — her ekranın kabı (tasarım, "Düzen"). Ekran kendi `maxWidth`ini YAZMAZ; genişlik ve sütun kararı burada verilir.
 *
 *   <Page>…paneller…</Page>                                 // tek sütun, en çok 1640 px
 *   <Page side={<ResultPanel … />}>…</Page>                 // sağda 440 px sütun; yer yoksa altta tek sütun
 *   <Page width="reading">…</Page>                          // form / ayar: satırlar 900 px'i geçmez
 *   <Page head={<Tabs … />} side={…} sideFirst>…</Page>     // sekmeler: genişte içeriğin üstünde, tek sütunda hep en üstte
 *
 * Kenar boşluğu, kaydırma ve ACİL DURDUR kabuğundur (`AppShell`): Page içeriğin genişliğini kabuğun ÖLÇTÜĞÜ alandan okur.
 */
import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { columnRule, type Design } from "@/theme/design";

export interface PageProps {
  children: ReactNode;
  /** İçeriğin başı (sekmeler): tek sütunda, üste alınan yan sütunun da ÜSTÜNDE. */
  head?: ReactNode;
  /** Sağ sütun: sonuç, ne yapılacağı, sağda açılan form. */
  side?: ReactNode;
  /** Tek sütuna inince yan sütun ÜSTTE mi (ör. açılan form)? Varsayılan altta. */
  sideFirst?: boolean;
  width?: "full" | "reading";
  /** Alçak pencerede (yan çevrik telefon) yan sütun daha dar yerde de yanda durur; iki sütunu dar ekrana göre kurulmuş ekranlar verir. */
  columnsWhenLow?: boolean;
  testID?: string;
}

export function Page({ children, head, side, sideFirst, width = "full", columnsWhenLow, testID }: PageProps) {
  const s = useDesignStyles(createStyles);
  const rule = columnRule(useResponsive());
  const wide = rule.wide || (!!columnsWhenLow && rule.low);
  const beside = wide && !!side;
  const aside = side ? <View style={beside ? s.side : s.stacked} testID={testID ? `${testID}-side` : undefined}>{side}</View> : null;
  // Ağaç her durumda aynı: yan sütun gelip gidince (sekme değişti, pencere daraldı) içerik yeniden kurulmaz, yazılan kaybolmaz.
  return (
    <View style={[s.page, beside && s.columns, !side && width === "reading" && s.reading]} testID={testID}>
      {wide ? null : head}
      {!beside && sideFirst ? aside : null}
      <View style={beside ? s.main : s.stacked}>{wide ? head : null}{children}</View>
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
