/**
 * ADIM 3 — HEDEF SEÇİMİ (araştırma AI Pro): kare üstünde tıklanabilir halkalar + yedek liste.
 *
 * Kedi hattında hedef ORGAN çiplerinden seçilir; fantom/petri'de hedef karede DURUR (2 tümör
 * odağı, 6 kuyu) ve hangisine doz verileceği görsel bir karardır. Halkalar bu kararı ekranda
 * verdirir; `id` KALICI kimliktir (backend `_kimlik_ata`) → seans şeridi ve onay mührü aynı
 * hedeften bahseder.
 *
 * ⚠️ KOORDİNAT: halkalar `pxn` (0..1, kare oranı) ile yerleştirilir, ham `px` ile DEĞİL. WS
 * önizlemesi kareyi 960 px'e küçültüp yayınlar (`imageW` küçültülmüş boyuttur); ham piksel /
 * küçültülmüş genişlik oranı işaretleri hedeften kaydırırdı.
 *
 * ⚠️ YEDEK LİSTE ZORUNLU: halkalar çakışabilir (yan yana kuyular) ve ekran okuyucuyla halka
 * gezinmek zordur. Aynı hedefler ≥44 px satırlarla listelenir; iki yol AYNI `onSec`i çağırır.
 */
import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ChevronDown, ChevronRight, Circle, CircleDot } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** `/ai/pro/status` ve WS `ai_vision` içindeki hedef adayı (yalnız-ek alanlar). */
export interface HedefAdayi {
  /** KALICI kimlik — `/ai/pro/organ` gövdesindeki `organ_id` budur. */
  id?: number;
  /** VERİ etiketi (onay mührü; Türkçe ön ekli "Tümör T1"). */
  label?: string;
  /** I18NI-A2.8: gösterim etiketi (sunucu istek / cihaz dilinde kurar; eski sunucuda yok → `label`). */
  etiketGosterim?: string;
  /** Kare oranına göre merkez [0..1, 0..1]. */
  pxn?: number[];
  x?: number;
  y?: number;
  z?: number;
  /** Modelin SINIFI (kanserli/sağlıklı) — kimlikle karıştırılmamalı. */
  organ_id?: number;
  reliability?: number;
  secili?: boolean;
}

const HALKA_ASGARI = 14;

/** "Kuyu B5" → "B5", "Tümör T1" → "T1": listede ve öneride yazan ad; öyle bir ad yoksa sıra numarası. */
const kisaAd = (h: HedefAdayi): string | undefined => /(?:^|\s)([A-Z]\d{1,2})$/.exec(h.etiketGosterim || h.label || "")?.[1];

/**
 * Sık duran hedeflerde (24 kuyulu plaka) 44'lük halkalar üst üste biner: numaralar okunmaz, dokunulan kuyu yerine sonra çizilen komşusu
 * seçilirdi. Halka en yakın iki hedefin arasına sığacak kadar küçülür; numara sığmıyorsa yazılmaz. Aynı seçim listede 44'lük satırlarla yapılır.
 */
export function halkaBoyu(hedefler: HedefAdayi[], kutu: { width: number; height: number }, tam: number): number {
  const yer = hedefler.flatMap(({ pxn }) => (pxn && pxn.length >= 2 ? [[pxn[0] * kutu.width, pxn[1] * kutu.height]] : []));
  const aralar = yer.flatMap(([x, y], i) => yer.slice(i + 1).map(([a, b]) => Math.hypot(x - a, y - b)));
  return Math.round(Math.max(HALKA_ASGARI, Math.min(tam, ...aralar)));
}

/** Kare ÜSTÜNE çizilen halkalar — kamera kutusunun içine mutlak konumla yerleştirilir. */
export function HedefHalkalari({
  hedefler,
  seciliId,
  onSec,
  kutu,
  kilitli = false,
}: {
  hedefler: HedefAdayi[];
  seciliId: number;
  onSec: (id: number) => void;
  kutu: { width: number; height: number } | null;
  kilitli?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  if (!kutu || hedefler.length === 0) return null;
  const boy = halkaBoyu(hedefler, kutu, styles.halka.width);
  const half = boy / 2; // halkanın ortası hedefin üstünde
  const numarali = boy > styles.halkaIc.minWidth;
  return (
    <View style={styles.katman} pointerEvents="box-none">
      {hedefler.map((h, i) => {
        const pxn = h.pxn;
        if (!pxn || pxn.length < 2) return null;
        const secim = seciliId > 0 ? h.id === seciliId : Boolean(h.secili);
        const guven = Math.round((Number(h.reliability) || 0) * 100);
        return (
          <TouchableOpacity
            key={h.id ?? i}
            testID={`hedef-halka-${h.id ?? i}`}
            style={[
              styles.halka,
              secim && styles.halkaSecili,
              {
                width: boy, height: boy, minWidth: boy, minHeight: boy,
                left: Math.round(pxn[0] * kutu.width - half),
                top: Math.round(pxn[1] * kutu.height - half),
              },
            ]}
            onPress={() => onSec(Number(h.id) || 0)}
            disabled={kilitli}
            accessibilityRole="button"
            accessibilityState={{ selected: secim, disabled: kilitli }}
            accessibilityLabel={t("ai.pro.hedef.etiket", {
              sira: i + 1,
              toplam: hedefler.length,
              ad: (h.etiketGosterim || h.label) || t("ai.pro.hedef.adsiz"),
              guven,
              durum: secim ? t("ai.pro.hedef.durumSecili") : "",
            })}
          >
            {numarali ? (
              <View style={[styles.halkaIc, secim && styles.halkaIcSecili]}>
                <Text style={[styles.halkaMetin, secim && styles.halkaMetinSecili]} maxFontSizeMultiplier={1}>{kisaAd(h) ?? i + 1}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Halkaların ZORUNLU yedeği: aynı hedefler dokunulabilir satırlar hâlinde.
 *  UX-089 (istem 136B G5b-3a): petri panelinde 19–24 satırlık hedef listesi sayfayı ~6,5 ekrana uzatıyordu → bu sayının ÜSTÜNDE liste
 *  katlı başlar ("Hedefler (19)"); fantom (2–3 hedef) AYNEN açık. Halkalar aynı `onSec`'i çağırır — liste bir dokunuşla açılan
 *  erişilebilir yedek olarak kalır. */
export const HEDEF_LISTESI_KATLAMA_ESIGI = 6;

export function HedefListesi({
  hedefler,
  seciliId,
  onSec,
  kilitli = false,
  otomatikMi = true,
}: {
  hedefler: HedefAdayi[];
  seciliId: number;
  onSec: (id: number) => void;
  kilitli?: boolean;
  /** Hiçbir hedef elle seçilmediyse (seciliId 0) etiket "otomatik seçildi" der. */
  otomatikMi?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const [acik, setAcik] = useState(false);
  if (hedefler.length === 0) return null;
  const katli = hedefler.length > HEDEF_LISTESI_KATLAMA_ESIGI;
  return (
    <View style={styles.liste}>
      {katli ? (
        <TouchableOpacity
          onPress={() => setAcik((a) => !a)}
          style={styles.satir}
          accessibilityRole="button"
          accessibilityState={{ expanded: acik }}
          testID="hedef-listesi-ac"
        >
          {acik ? <ChevronDown color={colors.textSecondary} size={styles.simge.width} /> : <ChevronRight color={colors.textSecondary} size={styles.simge.width} />}
          <Text style={styles.label}>{t("ai.pro.hedef.katli", { n: hedefler.length })}</Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.label}>{t("ai.pro.hedef.baslik")}</Text>
      )}
      {katli && !acik ? null : hedefler.map((h, i) => {
        const secim = seciliId > 0 ? h.id === seciliId : Boolean(h.secili);
        const guven = Math.round((Number(h.reliability) || 0) * 100);
        const oto = secim && otomatikMi && seciliId === 0;
        return (
          <TouchableOpacity
            key={h.id ?? i}
            testID={`hedef-satir-${h.id ?? i}`}
            style={[styles.satir, secim && styles.satirSecili]}
            onPress={() => onSec(Number(h.id) || 0)}
            disabled={kilitli}
            accessibilityRole="button"
            accessibilityState={{ selected: secim, disabled: kilitli }}
            accessibilityLabel={t("ai.pro.hedef.etiket", {
              sira: i + 1,
              toplam: hedefler.length,
              ad: (h.etiketGosterim || h.label) || t("ai.pro.hedef.adsiz"),
              guven,
              durum: oto ? t("ai.pro.hedef.durumOtomatik") : secim ? t("ai.pro.hedef.durumSecili") : "",
            })}
          >
            {secim ? <CircleDot color={colors.accent} size={styles.simge.width} /> : <Circle color={colors.textTertiary} size={styles.simge.width} />}
            <Text style={[styles.satirAd, secim && styles.satirAdSecili]}>
              {(h.etiketGosterim || h.label) || t("ai.pro.hedef.numara", { sira: i + 1 })}
            </Text>
            <Text style={styles.satirGuven}>{t("ai.ortak.yuzde", { deger: guven })}</Text>
            {oto ? <Text style={styles.oto}>{t("ai.pro.hedef.otomatik")}</Text> : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    katman: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    // Halkanın içi boştur, hedef görünür; koyu zemin yalnız numaranın altında.
    halka: {
      position: "absolute",
      width: d.control.min,
      height: d.control.min,
      minHeight: d.control.min,
      minWidth: d.control.min,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: colors.text,
      borderRadius: radius.pill,
    },
    halkaSecili: { borderWidth: 3, borderColor: colors.accent },
    halkaIc: { alignItems: "center", justifyContent: "center", minWidth: d.space.xl, minHeight: d.space.xl, paddingHorizontal: 2, borderRadius: radius.pill, backgroundColor: colors.scrim },
    halkaIcSecili: { backgroundColor: colors.accent },
    halkaMetin: { color: colors.text, fontSize: d.type.small - 1, fontWeight: "700" },
    halkaMetinSecili: { color: colors.onAccent },
    simge: { width: d.control.icon },
    liste: { gap: d.space.sm },
    label: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    satir: {
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.sm,
      minHeight: d.control.min,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.control,
    },
    satirSecili: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    satirAd: { flex: 1, color: colors.textSecondary, fontSize: d.type.body },
    satirAdSecili: { color: colors.text, fontWeight: "600" },
    satirGuven: { color: colors.text, fontSize: d.type.body, fontWeight: "500" },
    oto: { color: colors.textSecondary, fontSize: d.type.small },
  });
