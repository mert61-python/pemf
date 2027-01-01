// Author: mertaygn
/**
 * GENİŞLETİLEBİLİR METİN — "üç noktadan sonrası okunamıyor" (sahip bildirimi 2026-09-12).
 * =====================================================================================
 * "bildirim sığmayınca üç noktadan sonrasını kullanıcı hiçbir şekilde okuyamıyor,
 *  bildirimin üzerine tıklayınca tamamının açılması lazım aslında."
 * "ai analiz detaylarında yine üç nokta sorunu ... bunların üzerine tıklayınca tam metni
 *  gösterme özelliği kazandırılmalı diye düşünüyorum kullanıcı dostu bir çözüm üret."
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SÖZLEŞME
 * ═══════════════════════════════════════════════════════════════════════════════
 * · Kapalıyken `satir` satırda kırpılır (eski görünüm BİREBİR korunur).
 * · DOKUNUŞ HER ZAMAN AÇAR/KAPATIR — yetenek hiçbir sezgiye bağlı değildir.
 * · "… Tümünü gör" ipucu YALNIZ kırpılmış metinde çıkar: web'de kutu ölçülür (`kirpildiMi`, BG95), ölçülemiyorsa sezgi
 *   (`kirpikOlabilir`); ikisi yanılsa bile kullanıcı metne dokunarak yine ulaşır. Sığan metin açılınca da "Daha az" yazmaz (göz R1-30).
 * · Açıkken `numberOfLines` KALDIRILIR → metnin tamamı görünür ve seçilebilir kalır.
 *
 * ⚠️ NEDEN AYRI BİR BİLEŞEN: aynı arıza İKİ ayrı yerde bildirildi (bildirim paneli + AI
 * analiz detayları) ve depoda daha çok kırpılan cümle var. Her birine ayrı çözüm yazmak,
 * bir sonrakinde arızayı yeniden doğururdu — bu deponun tekrar eden sınıfı.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleProp, StyleSheet, Text, TextStyle, TouchableOpacity, View, ViewStyle } from "react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { kirpikOlabilir, kirpildiMi } from "@/utils/textTrim";
import { useTranslation } from "react-i18next";

export function ExpandableText({
  children,
  satir = 2,
  style,
  kapStili,
  testID,
  acEtiketi,
  kapatEtiketi,
}: {
  children: string;
  /** Kapalıyken gösterilecek satır sayısı (eski `numberOfLines` değeri ne ise o). */
  satir?: number;
  style?: StyleProp<TextStyle>;
  /** Dokunulabilir KABIN ek stili. En az dokunma hedefi zaten kapta (INC-D-55); satır sınırlı METNE minHeight verilmez (INC-A-18: web
   *  line-clamp kırpıntısı). */
  kapStili?: StyleProp<ViewStyle>;
  testID?: string;
  acEtiketi?: string;
  kapatEtiketi?: string;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [acik, setAcik] = useState(false);
  const metinRef = useRef<Text>(null);
  const [olculen, setOlculen] = useState<boolean | null>(null);
  // Metin ya da satır sayısı değişince ve kutunun boyu değişince (`onLayout`: dönen ekran, sonradan açılan panel) yeniden ölçülür.
  const olc = useCallback(() => {
    if (!acik && Platform.OS === "web") setOlculen(kirpildiMi(metinRef.current)); // native düğüm satır kırpmasını bildirmez → sezgi
  }, [acik]);
  useEffect(olc, [olc, children, satir]);
  const ipucuGoster = olculen ?? kirpikOlabilir(children, satir); // açıkken ölçülmez: açılmadan önceki sonuç kalır

  return (
    <TouchableOpacity
      onPress={() => setAcik((a) => !a)}
      accessibilityRole="button"
      accessibilityState={{ expanded: acik }}
      accessibilityHint={acik ? t("kabuk.genisletilebilir.kisaltIpucu") : t("kabuk.genisletilebilir.tamamiIpucu")}
      activeOpacity={0.7}
      style={[s.kap, kapStili]}
      testID={testID}
    >
      {/* ⚠️ `numberOfLines` AÇIKKEN `undefined` OLMALI, 0 DEĞİL: React Native'de 0 da
          "sınırsız" sayılır ama bazı sürümlerde `0` düşerek stilde kalıntı bırakıyor.
          `undefined` tek anlamlı "sınır yok" değeridir. */}
      <Text ref={metinRef} onLayout={olc} style={style} numberOfLines={acik ? undefined : satir} selectable
        testID={testID ? `${testID}-metin` : undefined}>
        {children}
      </Text>
      {ipucuGoster ? (
        <View style={s.ipucuSatiri}>
          <Text style={s.ipucu} testID={testID ? `${testID}-ipucu` : undefined}>
            {acik ? kapatEtiketi ?? t("kabuk.genisletilebilir.dahaAz") : acEtiketi ?? t("kabuk.genisletilebilir.tumunuGor")}
          </Text>
          {acik ? <ChevronUp color={colors.accent} size={s.ok.width} /> : <ChevronDown color={colors.accent} size={s.ok.width} />}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    kap: { minHeight: d.control.min, justifyContent: "center" },
    ipucuSatiri: { flexDirection: "row", alignItems: "center", gap: d.space.xs, marginTop: 2 },
    ipucu: { color: colors.accent, fontSize: d.type.small, fontWeight: "600" },
    ok: { width: d.type.small + 3 },
  });
