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
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { colors, spacing, typography, touch } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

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

const HALKA = 34;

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
  if (!kutu || hedefler.length === 0) return null;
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
                left: Math.round(pxn[0] * kutu.width - HALKA / 2),
                top: Math.round(pxn[1] * kutu.height - HALKA / 2),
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
            <Text style={[styles.halkaMetin, secim && styles.halkaMetinSecili]} numberOfLines={1}>
              {secim ? "✓" : String(i + 1)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Halkaların ZORUNLU yedeği: aynı hedefler dokunulabilir satırlar hâlinde. */
/** UX-089 (istem 136B G5b-3a): petri panelinde 19–24 satırlık hedef listesi sayfayı ~6,5 ekrana uzatıyordu → bu sayının ÜSTÜNDE liste
 *  katlı başlar ("🎯 Hedefler (19) ▸"); fantom (2–3 hedef) AYNEN açık. Halkalar aynı `onSec`'i çağırır — liste bir dokunuşla açılan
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
  const [acik, setAcik] = useState(false);
  if (hedefler.length === 0) return null;
  const katli = hedefler.length > HEDEF_LISTESI_KATLAMA_ESIGI;
  return (
    <View style={styles.liste}>
      {katli ? (
        <TouchableOpacity
          onPress={() => setAcik((a) => !a)}
          style={[styles.satir, { minHeight: touch.min }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: acik }}
          testID="hedef-listesi-ac"
        >
          <Text style={styles.label}>{acik ? t("ai.pro.hedef.katliKapat", { n: hedefler.length }) : t("ai.pro.hedef.katliAc", { n: hedefler.length })}</Text>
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
            <Text style={[styles.satirAd, secim && styles.satirAdSecili]} numberOfLines={1}>
              {secim ? "● " : "○ "}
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

const styles = StyleSheet.create({
  katman: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  // Dokunma tabanı ölçekle küçülmez (dokunma-hedefi kapısı: touch.min).
  halka: {
    position: "absolute", minHeight: touch.min, minWidth: touch.min,
    width: touch.min, height: touch.min, borderRadius: touch.min,
    borderWidth: 2, borderColor: "rgba(255,255,255,0.85)", backgroundColor: "rgba(15,23,42,0.35)",
    alignItems: "center", justifyContent: "center",
  },
  halkaSecili: { borderColor: colors.primary, borderWidth: 3, backgroundColor: "rgba(79,140,255,0.28)" },
  halkaMetin: { color: "#fff", fontWeight: "800", fontSize: typography.small },
  halkaMetinSecili: { color: colors.white },
  liste: { gap: spacing.xs },
  label: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  satir: {
    minHeight: touch.min, flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: "#0f172a", borderRadius: 8, paddingHorizontal: spacing.md,
    borderWidth: 1, borderColor: "#1e293b",
  },
  satirSecili: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  satirAd: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700", flex: 1 },
  satirAdSecili: { color: colors.white },
  satirGuven: { color: colors.primary, fontSize: typography.small, fontWeight: "800" },
  oto: { color: colors.textSubtle, fontSize: typography.small, fontStyle: "italic" },
});
