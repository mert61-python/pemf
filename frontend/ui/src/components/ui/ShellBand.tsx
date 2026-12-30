// Author: mertaygn, cglrgrkn
/** Kabuğun içerik üstündeki şeridi: her ekranda aynı `Notice`, sayfanın kenar boşluğuyla. Bağlantı, güncelleme ve veri uyarıları burada durur. */
import { StyleSheet, View } from "react-native";
import { Notice, type NoticeProps } from "@/components/ui/Notice";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";

export function ShellBand({ onLayout, ...props }: NoticeProps) {
  const s = useDesignStyles(createStyles);
  return <View style={s.band} onLayout={onLayout}><Notice {...props} /></View>;
}

const createStyles = (d: Design) =>
  // Üst boşluk kabın İÇİNDE: ölçülen yükseklik şeridin kapladığı yerin tamamıdır (✕ ile kapanınca o kadar yer boş kalır, `useHeldSpace`).
  StyleSheet.create({ band: { paddingTop: d.space.md, marginHorizontal: d.layout.edge } });
