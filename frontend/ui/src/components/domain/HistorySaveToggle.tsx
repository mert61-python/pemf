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
import { Check, Lock } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/AuthContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { kayitBagi, kaydiUnut, kaydiYenidenYaz, type AnalizKaydiBagi, type KayitKimligi, type KayitSozu } from "@/services/analysisRecord";
import { apiPost } from "@/services/apiClient";
import { useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export function HistorySaveToggle({ sonuc, onDegis }: { sonuc: object; onDegis?: (kayit: KayitSozu) => void }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { session } = useAuth();
  const op = useOperatorOptional();
  const benimEpostam = (op ? op.operatorEmail : session?.email || "").toLowerCase();
  const bag = kayitBagi(sonuc);
  const soz = bag?.soz ?? null;
  const [biten, setBiten] = useState<{ soz: KayitSozu; kimlik: KayitKimligi } | null>(null);
  const [siliniyor, setSiliniyor] = useState<AnalizKaydiBagi | null>(null);
  const [, yenidenCiz] = useState(0);
  const deleteLock = useLock()({ permission: "record.delete" });
  // Kayıt sonuçtan SONRA biter (kilitli veritabanında ~40 sn): yazılamadığı anlaşılınca satır kalkar.
  useEffect(() => { void soz?.then((kimlik) => setBiten({ soz, kimlik })); }, [soz]);
  // Silme sürerken yeni sonuç geldiyse biten silme YENİ kaydın bildirimi sanılmaz.
  const gosterilen = useRef(bag);
  useEffect(() => { gosterilen.current = bag; }, [bag]);

  if (!bag || (soz && biten?.soz === soz && biten.kimlik === null)) return null;
  const mesgul = siliniyor === bag;
  const locked = soz ? deleteLock : null; // işareti kaldırmak kaydı siler; yeniden koymak yalnız yazar
  const ad = t("ai.kayit.gecmiseKaydet");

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
        onPress={locked ? locked.explain : () => void degistir()}
        disabled={mesgul}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!soz, busy: mesgul, disabled: mesgul }}
        aria-checked={!!soz} // tarayıcıya `accessibilityState` ulaşmaz
        aria-busy={mesgul}
        accessibilityLabel={locked ? locked.named(ad) : ad}
        accessibilityHint={locked?.text}
      >
        <View style={[styles.kutu, soz ? styles.kutuDolu : null, (mesgul || locked) && styles.mesgul]}>{soz ? <Check color={colors.onAccent} size={styles.im.width} strokeWidth={3} /> : null}</View>
        <Text style={styles.yazi}>{ad}</Text>
        {locked ? <Lock color={colors.textTertiary} size={styles.im.width} /> : null}
      </TouchableOpacity>
      {soz ? null : <Text style={styles.not} accessibilityLiveRegion="polite">{t("ai.kayit.kaydedilmedi")}</Text>}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    satir: { flexDirection: "row", alignItems: "center", gap: d.space.md, minHeight: d.control.min, alignSelf: "flex-start" },
    kutu: { width: d.control.icon + 3, height: d.control.icon + 3, borderRadius: 4, borderWidth: 2, borderColor: colors.controlLine, alignItems: "center", justifyContent: "center" },
    kutuDolu: { backgroundColor: colors.accent, borderColor: colors.accent },
    mesgul: { opacity: 0.45 },
    im: { width: d.type.small + 1 },
    yazi: { color: colors.text, fontSize: d.type.body },
    not: { color: colors.textSecondary, fontSize: d.type.small },
  });
