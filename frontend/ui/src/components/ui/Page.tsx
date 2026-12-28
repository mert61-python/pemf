// Author: mertaygn, cglrgrkn
/**
 * Page — her ekranın kabı (tasarım, "Düzen"). Ekran kendi `maxWidth`ini YAZMAZ; genişlik ve sütun kararı burada verilir.
 *
 *   <Page>…paneller…</Page>                                 // tek sütun, en çok 1640 px
 *   <Page side={<ResultPanel … />}>…</Page>                 // sağda 440 px sütun; yer yoksa altta tek sütun
 *   <Page width="reading">…</Page>                          // form / ayar: satırlar 900 px'i geçmez
 *
 *   <Page side={…} stickySide>…uzun liste…</Page>           // liste kayarken sağ sütun ekranda kalır (web)
 *   <Page header={<ListToolbar … />} side={…}>…</Page>      // araç satırı iki sütunun üstünde, tam genişlikte (s. 35, 40)
 *
 * Kenar boşluğu, kaydırma ve ACİL DURDUR kabuğundur (`AppShell`): Page içeriğin genişliğini kabuğun ÖLÇTÜĞÜ alandan okur.
 */
import { ReactNode } from "react";
import { Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { colors } from "@/theme/tokens";

export interface PageProps {
  children: ReactNode;
  /** İki sütunun da üstünde duran bölüm (sekmeler, arama, süzgeçler): sağ sütun onun altından başlar. */
  header?: ReactNode;
  /** Sağ sütun: sonuç, ne yapılacağı, sağda açılan form. Açılıp kapanınca soldaki içerik yeniden kurulmaz. */
  side?: ReactNode;
  /** Tek sütuna inince yan sütun ÜSTTE mi (ör. açılan form)? Varsayılan altta. */
  sideFirst?: boolean;
  /** Solda uzun liste varsa: basılan satırın bilgisi, liste aşağı kaydırılmışken de görünsün. Sığmayan sütun kendi içinde kayar. */
  stickySide?: boolean;
  width?: "full" | "reading";
  testID?: string;
}

export function Page({ children, header, side, sideFirst, stickySide, width = "full", testID }: PageProps) {
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  const beside = !!side && contentWidth >= SIDE_BY_SIDE_MIN;
  const sticky = beside && stickySide && Platform.OS === "web";
  const reading = !side && width === "reading" && s.reading;
  const aside = side ? (
    <View style={beside ? [s.side, sticky && s.sideTall] : s.stacked} testID={testID ? `${testID}-side` : undefined}>
      {sticky ? <View style={STICKY}>{side}</View> : side}
    </View>
  ) : null;
  // Ağaç her durumda aynı: yan sütun gelip gidince (sekme değişti, pencere daraldı) içerik yeniden kurulmaz, yazılan kaybolmaz.
  const columns = (
    <>
      {!beside && sideFirst ? aside : null}
      <View style={beside ? s.main : s.stacked}>{children}</View>
      {beside || !sideFirst ? aside : null}
    </>
  );
  if (header === undefined) return <View style={[s.page, beside && s.columns, reading]} testID={testID}>{columns}</View>;
  return (
    <View style={[s.page, reading]} testID={testID}>
      {header}
      <View style={beside ? s.columns : s.stacked} testID={testID ? `${testID}-columns` : undefined}>{columns}</View>
    </View>
  );
}

/** Üst çubuk ile kaydırma alanının üst ve alt boşluğu düşülür: sütunun dibi ekranda kalır, sayfa onun yüzünden ayrıca kaymaz. */
const STICKY = {
  position: "sticky", top: 0, maxHeight: "calc(100vh - 212px)", overflowY: "auto", scrollbarWidth: "thin", scrollbarColor: `${colors.controlLine} transparent`,
} as unknown as ViewStyle;

const createStyles = (d: Design) =>
  StyleSheet.create({
    page: { width: "100%", maxWidth: d.layout.max, alignSelf: "center", gap: d.layout.gap },
    // Form / ayar sütunu ekranın SOLUNDAN başlar: ortalansa menüden kopuk, her ekranda başka sol kenar olurdu.
    reading: { maxWidth: d.layout.reading, alignSelf: "flex-start" },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: d.layout.gap },
    main: { flex: 1, minWidth: 0, gap: d.layout.gap },
    side: { width: d.layout.side, maxWidth: "45%", gap: d.layout.gap },
    sideTall: { alignSelf: "stretch" },
    stacked: { gap: d.layout.gap },
  });
