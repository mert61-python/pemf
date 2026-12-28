// Author: mertaygn
/**
 * JETON ROZETİ — üst barda kalan analiz hakkı (sahip isteği 2026-09-13:
 * "kullanıcı da kalan hakkını görmeli").
 *
 * ⚠️ ÜCRETLENDİRME KAPALIYKEN HİÇBİR ŞEY ÇİZMEZ. Bugün canlıda `PEMF_JETON_ENFORCED=0`;
 * rozet "0" deseydi operatör hakkının bittiğini sanardı (sınırsız çalışırken). Karar
 * backend'den gelir (`etkin:false`), arayüz tahmin ETMEZ.
 *
 * ⚠️ OKUNAMADIĞINDA "—" — 0 DEĞİL. Bakiye Supabase'den okunur; internetsiz klinikte okuma
 * düşer ve o an 0 yazmak çalışan sistemi bitmiş gibi gösterir.
 */
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Coins } from "lucide-react-native";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { emitToast } from "@/services/toastBridge";
import {
  bakiyeDurumu,
  bakiyeMetni,
  bilinmeyenBakiyeAciklamasi,
  jetonBakiyesiGetir,
  JETON_KAPALI,
  type JetonBakiyesi,
} from "@/services/jetonBakiye";
import { useTranslation } from "react-i18next";

/** Rozet kendi kendine tazelenir; analiz sonrası sayı elle yenilenmeden düşsün. */
const TAZELEME_MS = 60_000;

/**
 * Ücretlendirme KAPALIYKEN yoklama aralığı.
 *
 * ⚠️ İlk yazımda tek aralık vardı ve rozet, özellik kapalı olsa bile ömür boyu dakikada bir
 * istek atıyordu. Bugün canlıda `PEMF_JETON_ENFORCED=0`, yani bu **her klinikte** boşa giden
 * bir yoklamaydı (uygulama günlerce açık kalıyor — 24 saatte ~1440 istek, hepsi aynı
 * `{etkin:false}` cevabı için).
 *
 * ⚠️ Neden TAMAMEN durdurmuyoruz: ücretlendirme sonradan açılırsa (backend yeniden başlatılır)
 * açık duran istemci bunu bir daha ASLA fark etmezdi ve kullanıcı bakiyesini göremezdi.
 * 10 dakika, boşa yoklamayı 10 kat azaltırken kendiliğinden toparlamayı korur.
 */
const KAPALI_TAZELEME_MS = 600_000;

export function JetonRozeti({ kompakt = false }: { kompakt?: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [bakiye, setBakiye] = useState<JetonBakiyesi>(JETON_KAPALI);

  const tazele = useCallback(async () => {
    try {
      setBakiye(await jetonBakiyesiGetir());
    } catch {
      // jetonBakiyesiGetir zaten `silent`; buraya düşmesi beklenmez.
      /* istanbul ignore next -- SAVUNMA: jetonBakiyesiGetir reddetmez (silent, her yolda değer döner) */
      setBakiye(JETON_KAPALI);
    }
  }, []);

  // Aralık, öğrenilen duruma göre: açıkken 1 dk, kapalıyken 10 dk (bkz. KAPALI_TAZELEME_MS).
  const aralik = bakiye.etkin ? TAZELEME_MS : KAPALI_TAZELEME_MS;
  useEffect(() => {
    tazele();
    const id = setInterval(tazele, aralik);
    return () => clearInterval(id);
  }, [tazele, aralik]);

  const metin = bakiyeMetni(bakiye);
  // ⚠️ Ücretlendirme kapalıysa `metin` null döner → HİÇBİR ŞEY çizilmez (boş kutu bile yok).
  if (metin === null) return null;

  const durum = bakiyeDurumu(bakiye);
  const renk =
    durum === "bitti" ? colors.dangerText : durum === "az" ? colors.warn : colors.textSecondary;

  const aciklama = () => {
    if (durum === "bilinmiyor") {
      emitToast(bilinmeyenBakiyeAciklamasi(bakiye), "info"); // S-4B.5: metin tek yerde (jetonBakiye)
      return;
    }
    if (bakiye.odemeModeli === "kullandikca") {
      emitToast(t("ana.jeton.faturalanmamis", { count: bakiye.borc ?? 0 }), "info");
      return;
    }
    const m = bakiye.maliyet || {};
    emitToast(
      t("ana.jeton.aciklama", { kalan: bakiye.kalan, goruntu: m.goruntu ?? 1, arastirma: m.agir_arastirma ?? 3, otonom: m.ai_pro_seans ?? 5 }),
      durum === "bitti" ? "error" : "info",
    );
  };

  return (
    <Pressable
      onPress={aciklama}
      style={[s.badge, durum === "bitti" && s.badgeEmpty, durum === "az" && s.badgeLow]}
      accessibilityRole="button"
      accessibilityLabel={t("ana.jeton.etiket", { metin })}
    >
      <Coins size={s.icon.width} color={renk} />
      <Text style={[s.amount, { color: renk }]} numberOfLines={1}>
        {metin}
      </Text>
      {!kompakt && (
        <Text style={s.unit} numberOfLines={1}>
          {t("ana.jeton.birim")}
        </Text>
      )}
    </Pressable>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    badge: { flexDirection: "row", alignItems: "center", gap: d.space.xs, paddingHorizontal: d.space.sm, minHeight: d.control.min, borderRadius: radius.control, borderWidth: 1, borderColor: colors.controlLine },
    badgeLow: { borderColor: colors.warnLine },
    badgeEmpty: { borderColor: colors.dangerLine },
    icon: { width: d.control.icon - 2 },
    amount: { fontSize: d.type.body, fontWeight: "700", fontVariant: ["tabular-nums"] },
    unit: { fontSize: d.type.small, color: colors.textSecondary },
  });
