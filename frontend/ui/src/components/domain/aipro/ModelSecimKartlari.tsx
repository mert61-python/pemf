/**
 * ADIM 1 — HEDEF MODELİ SEÇİMİ (araştırma AI Pro).
 *
 * Sahip isteği: araştırma modunda AI Pro kedi yerine iki modelle çalışır. Kart, seçimden ÖNCE üç
 * soruyu yanıtlar: bu model NE yapar, bu cihazda KURULU mu, şu an DOZ verebilir mi.
 *
 * ⚠️ Kartlar yetki vermez: seçim yalnız isteklerin `model` alanını belirler. Doz onayı ve sürüş
 * backend'de mühür + `PEMF_ARASTIRMA_AIPRO` bayrağıyla kapılıdır (bkz. ai/ai_pro_hedef.py).
 *
 * ⚠️ Bayrak KAPALIYKEN kart PASİF DEĞİL, "yalnız görüntüleme" olarak işaretlenir: hazırlık
 * önizlemesi (kamera + hedef + 3B konum rozeti) bayraktan bağımsız çalışır ve sahibin tezgâh
 * ölçümü (plan kararı #6: hedef düzlemini ölçüp yazmak) tam bu önizlemeyi gerektirir. Öneri/sürüş
 * yolunu backend 409 ile kapatır ve kart bunu peşinen söyler.
 *
 * FK1b · Y422 (sahip 05-12): FANTOM sürüşü üründe AÇIK — backend `arastirmaAiProFantomAcik: true` gönderir; genel bayrak yalnız petriyi
 * kapatır ve not yalnız petriyi söyler. Eski backend alanı göndermezse fantom genel bayrağa düşer (eski "fantom/petri" notu);
 * T-f dönemi backend fantomu kapalı bildirirse kart genel "Deneysel" rozetini taşır (fantoma özel kilit metni kaldırıldı).
 */
import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { colors, spacing, typography, touch } from "@/theme/tokens";
import { type HedefModeli, modelProfili } from "@/components/domain/aiProProfilleri";
import { useTranslation } from "react-i18next";

/** Modelin kurulum durumu — `GET /api/ai/hazirlik` envanterinden türetilir. */
export type KurulumDurumu = "hazir" | "eksik" | "bilinmiyor";

export function ModelSecimKartlari({
  modeller,
  secili,
  onSec,
  kilitli = false,
  kilitNedeni = "",
  kurulum = {},
  arastirmaAcik = null,
  fantomAcik = null,
}: {
  modeller: HedefModeli[];
  secili: HedefModeli | "";
  onSec: (m: HedefModeli) => void;
  /** Seans/hazırlık sürerken model değiştirilemez. */
  kilitli?: boolean;
  kilitNedeni?: string;
  /** null = envanter henüz okunmadı (BG73). */
  kurulum?: Partial<Record<HedefModeli, KurulumDurumu>> | null;
  /** `arastirmaAiProAcik`: null = bilinmiyor (eski sunucu / durum okunamadı). */
  arastirmaAcik?: boolean | null;
  /** `arastirmaAiProFantomAcik` (FK1b · Y422: yeni backend hep true): null = bilinmiyor (eski sunucu) → `arastirmaAcik`. */
  fantomAcik?: boolean | null;
}) {
  const { t } = useTranslation();
  // Modelin SÜRÜŞ durumu — fantom backend'in bildirdiğine, öteki araştırma modelleri (petri) genel bayrağa bağlı.
  const surusAcik = (m: HedefModeli): boolean | null => (m === "fantom" && fantomAcik !== null ? fantomAcik : arastirmaAcik);
  const fantomKapali = modeller.includes("fantom") && surusAcik("fantom") === false;
  /** UX-092 (istem 136B G5b-3a): "Seans/hazırlık sürerken model değiştirilemez — önce durdurun." hazırlık boyunca SÜREKLİ görünüyordu →
   *  yalnız kilitli karta dokununca. Kilitliyken `onSec` ASLA çağrılmaz (ekran yanlış modeli göstermesin); kilit kalkınca neden gizlenir. */
  const [nedenGorunur, setNedenGorunur] = useState(false);
  useEffect(() => { if (!kilitli) setNedenGorunur(false); }, [kilitli]);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t("ai.pro.model.baslik")}</Text>
      {modeller.map((m) => {
        const p = modelProfili(m);
        const secim = secili === m;
        // BG73: yanıt gelmeden "okunamadı" denmez — null = henüz okunuyor
        const durum = kurulum ? (kurulum[m] ?? "bilinmiyor") : "okunuyor";
        const eksik = durum === "eksik";
        const pasif = kilitli || eksik;
        return (
          <TouchableOpacity
            key={m}
            style={[styles.kart, secim && styles.kartSecili, pasif && styles.kartPasif]}
            onPress={() => (kilitli ? setNedenGorunur(true) : onSec(m))}
            disabled={eksik}
            accessibilityRole="button"
            accessibilityLabel={`${p.baslik}: ${p.aciklama}`}
            // UX-092: kilitli kart dokunulabilir (nedeni gösterir) — RN `disabled` erişilebilirlik durumunu ezer; ekran okuyucu kilidi
            // ipucundan duyar (görünür neden dokununca).
            accessibilityHint={kilitli && kilitNedeni ? kilitNedeni : undefined}
            accessibilityState={{ selected: secim, disabled: eksik }}
          >
            <View style={styles.kartUst}>
              <Text style={styles.simge}>{p.simge}</Text>
              <Text style={[styles.baslik, secim && styles.baslikSecili]} numberOfLines={1}>
                {p.baslik}
              </Text>
              {secim ? <Text style={styles.tik}>✓</Text> : null}
            </View>
            <Text style={styles.aciklama}>{p.aciklama}</Text>
            <View style={styles.rozetler}>
              {durum === "hazir" ? (
                <Text style={[styles.rozet, styles.rozetIyi]}>{t("ai.pro.model.kurulu")}</Text>
              ) : eksik ? (
                <Text style={[styles.rozet, styles.rozetKotu]}>{t("ai.pro.model.kurulumEksik")}</Text>
              ) : durum === "okunuyor" ? (
                <Text style={styles.rozet}>{t("ai.pro.model.kurulumOkunuyor")}</Text>
              ) : (
                <Text style={styles.rozet}>{t("ai.pro.model.kurulumBilinmiyor")}</Text>
              )}
              {surusAcik(m) === false ? (
                <Text style={[styles.rozet, styles.rozetUyari]}>{t("ai.pro.model.deneysel")}</Text>
              ) : null}
            </View>
          </TouchableOpacity>
        );
      })}
      {kilitli && kilitNedeni && nedenGorunur ? <Text style={styles.kilit} testID="aipro-model-kilit-nedeni">{kilitNedeni}</Text> : null}
      {arastirmaAcik === false ? (
        <Text style={styles.note}>
          {fantomKapali ? t("ai.pro.model.dozOnaylanamaz") : t("ai.pro.model.petriDozOnaylanamaz")}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  label: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  // Dokunma tabanı ölçekle küçülmez (dokunma-hedefi kapısı: touch.min).
  kart: {
    minHeight: touch.min, backgroundColor: "#0f172a", borderRadius: 12, padding: spacing.md,
    borderWidth: 1, borderColor: "#1e293b", gap: spacing.xs,
  },
  kartSecili: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  kartPasif: { opacity: 0.5 },
  kartUst: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  simge: { fontSize: typography.subtitle },
  baslik: { color: colors.text, fontSize: typography.body, fontWeight: "800", flex: 1 },
  baslikSecili: { color: colors.white },
  tik: { color: colors.primary, fontSize: typography.body, fontWeight: "800" },
  aciklama: { color: colors.textMuted, fontSize: typography.small },
  rozetler: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  rozet: {
    color: colors.textSubtle, fontSize: typography.small, fontWeight: "700",
    backgroundColor: "#1e293b", borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 2,
  },
  rozetIyi: { color: "#bbf7d0", backgroundColor: colors.successSoft },
  rozetKotu: { color: "#fecaca", backgroundColor: colors.dangerSoft },
  rozetUyari: { color: "#fde68a", backgroundColor: colors.warningSoft },
  kilit: { color: colors.warning, fontSize: typography.small, fontWeight: "700" },
  note: { color: colors.textMuted, fontSize: typography.small, fontStyle: "italic" },
});
