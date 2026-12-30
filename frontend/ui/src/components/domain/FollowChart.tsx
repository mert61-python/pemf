// Author: mertaygn
/**
 * TAKİP GRAFİĞİ — aynı hayvanın analizleri zaman içinde (sahip isteği 2026-09-12, öneri #4).
 * ========================================================================================
 * Ev sahibi "Mia'nın durumu iyiye mi gidiyor?" sorusunu tek bakışta görsün.
 *
 * ⚠️ ÇİZİM SVG DEĞİL, DÜZ `View`LARLA: bu ekranda zaten bir grafik kütüphanesi yok ve
 * yalnız bir mini-eğilim için `react-native-chart-kit` çekmek (SVG + bağımlılık) bu kartın
 * hak ettiğinden fazlası olurdu. Çubuklar `flex` ile oranlanır — RNW'de de birebir çalışır.
 *
 * ⚠️ SERİ KURALLARI `utils/followSeries.ts`TE: tek modül · tek ölçüt · en az iki nokta.
 * Bu bileşen yalnız ÇİZER; "ne çizilir" kararı saf ve test edilebilir yerdedir.
 */
import { StyleSheet, Text, View } from "react-native";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { decimalText } from "@/utils/driveInputs";
import type { TakipSerisi } from "@/utils/followSeries";
import { useTranslation } from "react-i18next";

export function FollowChart({ seri, hasta, testID = "takip-grafigi" }: {
  seri: TakipSerisi;
  hasta: string;
  testID?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const degerler = seri.noktalar.map((n) => n.deger);
  const enBuyuk = Math.max(...degerler);
  const enKucuk = Math.min(...degerler);
  // ⚠️ TABAN SIFIR (negatif yoksa): eksen en küçük değerden başlarsa 41 ile 42 arasındaki
  // fark DAĞ gibi görünür ve ev sahibi olmayan bir iyileşme/kötüleşme okur.
  const taban = Math.min(0, enKucuk);
  const aralik = Math.max(1, enBuyuk - taban);

  const ilk = seri.noktalar[0].deger;
  const son = seri.noktalar[seri.noktalar.length - 1].deger;
  const fark = son - ilk;
  // ⚠️ D6.22 (B-6.17): yön YALNIZ artışı "iyiye gidiş" olduğu bilinen ölçütte renklenir (yara kapanması); güven / tümör / kuyu
  // sayısında artış yeşil "iyileşme" diye boyanmaz — nötr. İG-6.134: ondalıklı ölçüm (kapanma %29.3 → %41.62) farkı kayan nokta
  // artığıyla (12.319999999999997) değil, ölçümün kendi duyarlığıyla (≤ 2 basamak) yazılır.
  const farkRengi = fark === 0 || !seri.artisIyi ? s.farkNotr : fark > 0 ? s.farkArti : s.farkEksi;
  const farkBuyuklugu = Math.round(Math.abs(fark) * 100) / 100;

  return (
    <Panel
      title={t("ai.pro.takip.baslik", { ad: hasta, baslik: seri.baslik })}
      action={
        <Text style={[s.fark, farkRengi]} testID={`${testID}-fark`}>
          {fark > 0 ? "▲" : fark < 0 ? "▼" : "■"} {decimalText(String(farkBuyuklugu))}
          {seri.birim}
        </Text>
      }
      testID={testID}
    >
      <View style={s.grafik} testID={`${testID}-cubuklar`}>
        {seri.noktalar.map((n, i) => (
          <View key={`${n.t}-${i}`} style={s.sutun}>
            <Text style={s.deger} numberOfLines={1}>
              {decimalText(String(n.deger))}
              {seri.birim}
            </Text>
            <View style={s.cubukYuvasi}>
              {/* Yükseklik ORANLA verilir: kap yüksekliği bilinmeden de doğru çalışır. */}
              <View style={[s.cubuk, { flex: Math.max(0.04, (n.deger - taban) / aralik) }]} />
              <View style={{ flex: Math.max(0, 1 - (n.deger - taban) / aralik) }} />
            </View>
            <Text style={s.tarih} numberOfLines={1}>{n.etiket}</Text>
          </View>
        ))}
      </View>

      {/* ⚠️ DIŞARIDA KALANLAR SESSİZ BIRAKILMAZ: karışık modüllü geçmişte kullanıcı
          "neden 3 analiz var ama grafikte 2 nokta?" diye sormamalı. */}
      {seri.disaridaKalan > 0 ? (
        <Text style={s.not} testID={`${testID}-disarida`}>
          {t("ai.pro.takip.disarida", { count: seri.disaridaKalan })}
        </Text>
      ) : null}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    fark: { fontSize: d.type.body, fontWeight: "700", fontVariant: ["tabular-nums"] },
    farkArti: { color: colors.good },
    farkEksi: { color: colors.warn },
    farkNotr: { color: colors.textSecondary },
    // Yazı büyütülünce çubuklara yer kalır: yükseklik yazı boyundan.
    grafik: { flexDirection: "row", alignItems: "flex-end", gap: d.space.sm, height: d.type.small * 11 },
    sutun: { flex: 1, minWidth: 0, alignItems: "center", height: "100%" },
    deger: { color: colors.text, fontSize: d.type.small, fontWeight: "600", fontVariant: ["tabular-nums"] },
    cubukYuvasi: { flex: 1, width: "100%", maxWidth: d.control.row, flexDirection: "column-reverse", marginVertical: d.space.xs },
    cubuk: { backgroundColor: colors.data, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    tarih: { color: colors.textSecondary, fontSize: d.type.small },
    not: { color: colors.textSecondary, fontSize: d.type.small },
  });
