// Author: mertaygn, cglrgrkn
/**
 * DA-21 (UX-069 kalanı, K-b44) — sonuç kartında "Geçmişe kaydet ✓", varsayılan AÇIK.
 *
 * Kayıt analiz bitince kendiliğinden yazılır; işaret kaldırılınca o kayıt silinir, yeniden konunca yeniden yazılır (denemelik sonuç
 * geçmişi doldurmaz). Silme sunucunun tekil silme kuralıyla gider (yalnız kendi kaydı); reddedilirse nedeni bildirimde yazar ve işaret
 * yerinde kalır. Kaydı olmayan sonuçta (yüz bulunamadı, güvenilmez ses, canlı görüntü) ya da kayıt yazılamadıysa satır çizilmez.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Check } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/AuthContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { kayitBagi, kaydiUnut, kaydiYenidenYaz, type AnalizKaydiBagi, type KayitKimligi, type KayitSozu } from "@/services/analysisRecord";
import { apiPost } from "@/services/apiClient";
import { colors, rf, rs, spacing, touch } from "@/theme/tokens";

export function HistorySaveToggle({ sonuc, onDegis }: { sonuc: object; onDegis?: (kayit: KayitSozu) => void }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const op = useOperatorOptional();
  const benimEpostam = (op ? op.operatorEmail : session?.email || "").toLowerCase();
  const bag = kayitBagi(sonuc);
  const soz = bag?.soz ?? null;
  const [biten, setBiten] = useState<{ soz: KayitSozu; kimlik: KayitKimligi } | null>(null);
  const [siliniyor, setSiliniyor] = useState<AnalizKaydiBagi | null>(null);
  const [, yenidenCiz] = useState(0);
  // Kayıt sonuçtan SONRA biter (kilitli veritabanında ~40 sn): yazılamadığı anlaşılınca satır kalkar.
  useEffect(() => { void soz?.then((kimlik) => setBiten({ soz, kimlik })); }, [soz]);
  // Silme sürerken yeni sonuç geldiyse biten silme YENİ kaydın bildirimi sanılmaz.
  const gosterilen = useRef(bag);
  useEffect(() => { gosterilen.current = bag; }, [bag]);

  if (!bag || (soz && biten?.soz === soz && biten.kimlik === null)) return null;
  const mesgul = siliniyor === bag;

  const degistir = async () => {
    if (!bag.soz) {
      kaydiYenidenYaz(bag);
    } else {
      setSiliniyor(bag);
      const id = await bag.soz;
      const silindi = id === null ? null : await apiPost<{ status?: string } | null>("/ai/log/delete", { id, operator_email: benimEpostam }, null);
      setSiliniyor(null);
      if (!silindi) return; // nedeni apiPost bildirdi; kayıt duruyor, işaret de
      kaydiUnut(bag);
    }
    if (gosterilen.current === bag) onDegis?.(bag.soz);
    yenidenCiz((n) => n + 1);
  };

  return (
    <View testID="gecmise-kaydet">
      <TouchableOpacity
        style={styles.satir}
        onPress={() => void degistir()}
        disabled={mesgul}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!soz, busy: mesgul, disabled: mesgul }}
        aria-checked={!!soz} // tarayıcıya `accessibilityState` ulaşmaz
        aria-busy={mesgul}
        accessibilityLabel={t("ai.kayit.gecmiseKaydet")}
      >
        <View style={[styles.kutu, soz ? styles.kutuDolu : null, mesgul && styles.mesgul]}>{soz ? <Check color={colors.white} size={rs(14)} /> : null}</View>
        <Text style={styles.yazi}>{t("ai.kayit.gecmiseKaydet")}</Text>
      </TouchableOpacity>
      {soz ? null : <Text style={styles.not} accessibilityLiveRegion="polite">{t("ai.kayit.kaydedilmedi")}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  satir: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: touch.min, alignSelf: "flex-start" },
  kutu: { width: rs(22), height: rs(22), borderRadius: rs(6), borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  kutuDolu: { backgroundColor: colors.primary, borderColor: colors.primary },
  mesgul: { opacity: 0.45 },
  yazi: { color: colors.text, fontSize: rf(14), fontWeight: "600" },
  not: { color: colors.textMuted, fontSize: rf(12), lineHeight: rf(18) },
});
