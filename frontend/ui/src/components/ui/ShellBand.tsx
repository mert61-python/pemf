// Author: mertaygn, cglrgrkn
/** Kabuğun içerik üstündeki şeridi: her ekranda aynı `Notice`, sayfanın kenar boşluğuyla. Bağlantı, güncelleme ve veri uyarıları burada durur. */
import { StyleSheet, View } from "react-native";
import { Notice, type NoticeProps } from "@/components/ui/Notice";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";

export function ShellBand(props: NoticeProps) {
  const s = useDesignStyles(createStyles);
  return <View style={s.band}><Notice {...props} /></View>;
}

const createStyles = (d: Design) =>
  StyleSheet.create({ band: { marginTop: d.space.md, marginHorizontal: d.layout.edge } });
