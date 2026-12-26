// Author: mertaygn, cglrgrkn
/**
 * B5 (E:G5b-5) — Ayarlar BÖLÜM LİSTESİ: geniş ekranda solda dikey liste, telefonda içeriğin üstünde (taslak `ZINCIR\ux\taslak\ux3\png\
 * ayarlar-ideal-*`). Bölümler profile göre `config/access.ts` `ayarBolumleri` (TEK KAYNAK); bu bileşen yalnız çizer.
 * Seçili bölüm renkle TEK BAŞINA söylenmez: dolgu + `accessibilityState.selected` (+ RN-web için `aria-current="page"`). Her öğe `touch.min`.
 */
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { AyarBolumu } from "@/config/access";
import { colors, radius, spacing, touch, typography } from "@/theme/tokens";

export function AyarBolumListesi({ bolumler, secili, onSec, etiket, yanYana }: {
  bolumler: readonly AyarBolumu[];
  secili: AyarBolumu;
  onSec: (b: AyarBolumu) => void;
  /** Bölümün görünen adı (profile / cihaza göre — örn. cihazın kendi ekranında "Telefonlar"). */
  etiket: (b: AyarBolumu) => string;
  /** Geniş düzen: liste solda sabit genişlikte (içerik sağda). */
  yanYana: boolean;
}) {
  return (
    <View style={[styles.liste, yanYana && styles.listeYanYana]} testID="ayar-bolum-listesi">
      {bolumler.map((b) => {
        const s = b === secili;
        return (
          <TouchableOpacity
            key={b}
            testID={`ayar-bolum-${b}`}
            style={[styles.oge, s && styles.ogeSecili]}
            onPress={() => onSec(b)}
            accessibilityRole="button"
            accessibilityState={{ selected: s }}
            // RN-web 0.21 `accessibilityState`i DOM'a eşlemez (yalnız aria-*). INC-E-34 (3) (E-G5b-5 PUI-4): `aria-selected` `button` rolünde
            // GEÇERSİZ (ARIA 1.2 — yalnız tab / option / row …; Chromium / WebView2 + NVDA / Narrator duyurmaz) → web'de `aria-current="page"`.
            aria-current={s ? "page" : undefined}
            accessibilityLabel={etiket(b)}
          >
            <Text style={[styles.metin, s && styles.metinSecili]}>{etiket(b)}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  liste: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.xs,
    marginBottom: spacing.md,
    gap: spacing.xs,
    backgroundColor: colors.panel,
  },
  listeYanYana: { width: 240, alignSelf: "flex-start", marginRight: spacing.md },
  oge: {
    minHeight: touch.min,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  ogeSecili: { backgroundColor: colors.primarySoft },
  metin: { color: colors.textMuted, fontSize: typography.body, fontWeight: "600" },
  metinSecili: { color: colors.text, fontWeight: "800" },
});
