/**
 * KALİBRASYON ROZETİ — "3B konum gerçekten ölçüldü mü?" sorusunun sade dille yanıtı.
 *
 * Sahip kararı #4: kabin işareti (ArUco) ZORUNLU. Backend işaretsiz yöntemlere güven tavanı
 * uygular (`YONTEM_TAVANI_VARSAYILAN` 0,25 < eşik 0,3) → işaret görünmezse öneri hiç üretilmez.
 * Rozet o REDDİ önceden anlaşılır kılar: operatör "neden öneri gelmiyor" diye beklemez, kamerayı
 * ya da yerleşimi düzeltir.
 *
 * KD-3a (B-KD3a.1, tezgâh 2026-11-11): SABİT DÜZLEM kipinde (`sabit_duzlem` — kabin kalibrasyonu, ArUco ARANMAZ) rozet
 * "kabin işareti (kare kod) görünmüyor" diyordu: konum ölçülse de (onay penceresi) kapı kalibrasyon nedeniyle kesse de
 * (taban ayarı yanlış → "kamera oynamış"). Artık: ölçüldüyse "kabin kalibrasyonuyla ölçüldü"; kapı FİZİKSEL nedenle
 * kestiyse sunucunun EYLEM metni (`kapiEylem`, istek / cihaz dilinde); ikisi de yoksa "numune aranıyor".
 *
 * ⚠️ Ham yöntem adı (`aruco_pnp`, `sabit_duzlem`, `phantom_length`, `pixel`) kullanıcıya GÖSTERİLMEZ — eylem
 * söyleyen hata kuralı. Teknik ad yalnız erişilebilirlik ipucunda/log'da anlamlıdır.
 */
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CircleCheck, CircleDashed, TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

type Durum = "iyi" | "kotu" | "bekliyor";

export function KalibrasyonRozeti({
  yontem,
  gorunur = true,
  localized = false,
  kapiEylem = "",
  kameraAcik = false,
}: {
  yontem?: string;
  gorunur?: boolean;
  /** Konum bu karede ölçüldü mü (onay penceresinde her zaman true — öneri yalnız lokalize karede üretilir). */
  localized?: boolean;
  /** KD-3a: kapının FİZİKSEL eylem metni (sunucu `kapiEylem`; kesmediyse boş). */
  kapiEylem?: string;
  /** ODD K-4: kamera açık (önizleme / seans) — yöntem henüz gelmediyse "kamera açılınca ölçülür" DEĞİL "ölçülüyor". */
  kameraAcik?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  if (!gorunur) return null;
  const simgeler: Record<Durum, ReactNode> = {
    iyi: <CircleCheck color={colors.good} size={styles.simge.width} />,
    kotu: <TriangleAlert color={colors.warn} size={styles.simge.width} />,
    bekliyor: <CircleDashed color={colors.textSecondary} size={styles.simge.width} />,
  };
  const rozet = (durum: Durum, metin: string, testID?: string) => (
    <View style={[styles.rozet, styles[durum]]} testID={testID}>
      {simgeler[durum]}
      <Text style={styles.metin}>{metin}</Text>
    </View>
  );
  const y = String(yontem || "");
  if (y === "sabit_duzlem") {
    const eylem = String(kapiEylem || "");
    if (localized) return rozet("iyi", t("ai.pro.kalibrasyon.duzlemOlculdu"), "kalibrasyon-rozeti-duzlem-iyi");
    if (eylem) return rozet("kotu", t("ai.pro.kalibrasyon.duzlemOlculemedi", { eylem }), "kalibrasyon-rozeti-duzlem-kotu");
    return rozet("bekliyor", t("ai.pro.kalibrasyon.duzlemBekliyor"), "kalibrasyon-rozeti-duzlem-bekliyor");
  }
  if (!y) return rozet("bekliyor", kameraAcik ? t("ai.pro.kalibrasyon.olculuyor") : t("ai.pro.kalibrasyon.bekliyor"));
  return y === "aruco_pnp" ? rozet("iyi", t("ai.pro.kalibrasyon.dogrulandi")) : rozet("kotu", t("ai.pro.kalibrasyon.olculemedi"));
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    rozet: {
      flexDirection: "row",
      alignItems: "center",
      gap: d.space.sm,
      paddingVertical: d.space.sm,
      paddingHorizontal: d.space.md,
      borderWidth: 1,
      borderRadius: radius.control,
    },
    iyi: { borderColor: colors.good, backgroundColor: colors.goodSoft },
    kotu: { borderColor: colors.warnLine, backgroundColor: colors.warnSoft },
    bekliyor: { borderColor: colors.line, backgroundColor: colors.surfaceAlt },
    simge: { width: d.control.icon },
    metin: { flex: 1, color: colors.text, fontSize: d.type.small, fontWeight: "500" },
  });
