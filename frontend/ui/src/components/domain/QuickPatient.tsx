// Author: mertaygn, cglrgrkn
/**
 * UX-031 (B3 · A:G5b-2) — HASTA SEÇMEDEN BAŞLAT'A BASINCA hızlı seçim: "Hasta seçilmedi — yukarıdan hasta seçin" uyarısı (kritik metin, AYNEN)
 * kapanınca seçici 480 px yukarıdaydı. Başlat'ın HEMEN üstünde son 3 kayıt (sunucu sırası yeniden eskiye) + [Hasta ekle] + kapat; seçince
 * hasta seçilir, Başlat'a bir kez daha basılır (başlatma kendiliğinden YAPILMAZ — değer onayı / kapı aynı yol).
 * KAPSAM: seçicinin kuralı AYNEN — `effectiveScope` + `inScope` (D2.68 · Y103 fail-closed · Y115); yapısal kapı `/patients` okuyan her dosyada
 * `inScope(` arar (frontend/ui/tests/test_scope_ownership.py).
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useAppNav } from "@/context/AppNavContext";
import { useOpenNewRecord } from "@/hooks/useOpenNewRecord";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { apiGet } from "@/services/apiClient";
import { colors, radius, rf, spacing, touch } from "@/theme/tokens";
import { effectiveScope, inScope, kimlikIstemi, kimlikIstemiMetni } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta, type HastaKaydi } from "@/utils/patientIdentity";
import { profilSozlugu } from "@/utils/profileTerms";

interface Hasta extends HastaKaydi { id: string; species?: string; operator_email?: string | null }

/** Kaç kayıt (UX-031: "son 3 hasta"). */
export const HIZLI_SECIM_SAYISI = 3;
/** INC-A-53 (3) (PF-1 / DOG-3): sayfalı istek — limitsiz /patients 3 satır için bütün tabloyu deşifre ettirir (Ana Ekran'la aynı sayfa). */
export const HIZLI_SECIM_SAYFASI = 30;

export function QuickPatient({ onKapat }: { onKapat: () => void }) {
  const { t } = useTranslation();
  const { setSelectedPatient } = useAppNav();
  const yeniKayitAc = useOpenNewRecord(true);
  const { isExpert, isResearcher } = useUserMode();
  const S = profilSozlugu({ petOwner: !isExpert && !isResearcher, researcher: isResearcher });
  const op = useOperatorOptional();
  const myEmail = (op?.operatorEmail || "").toLowerCase();
  const kapsam = effectiveScope("all", { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  // INC-A-53 (3) (DG-5): "okunamadı" BOŞ liste DEĞİL (503 "DB açılamadı" → "Kayıtlı hasta yok" + [Hasta ekle] = ÇİFT kart; D2-3.1 / D2.66).
  const [liste, setListe] = useState<Hasta[] | "okunamadi" | null>(null);
  const [deneme, setDeneme] = useState(0);

  useEffect(() => {
    let iptal = false;
    void apiGet<{ data?: Hasta[] } | null>(`/patients?limit=${HIZLI_SECIM_SAYFASI}`, null, { silent: true }).then((r) => {
      if (!iptal) setListe(r && Array.isArray(r.data) ? r.data : "okunamadi");
    });
    return () => { iptal = true; };
  }, [deneme]);

  const son = (Array.isArray(liste) ? liste : []).filter((h) => inScope(h, kapsam, myEmail)).slice(0, HIZLI_SECIM_SAYISI);

  return (
    <View style={styles.kap} testID="kontrol-hasta-hizli">
      <View style={styles.basSatir}>
        <Text style={styles.baslik}>{t("hasta.kapi.hizliBaslik")}</Text>
        <TouchableOpacity style={styles.kapat} onPress={onKapat} accessibilityRole="button" accessibilityLabel={t("ortak.kapat")}
          testID="kontrol-hasta-hizli-kapat">
          <Text style={styles.kapatYazi}>✕</Text>
        </TouchableOpacity>
      </View>
      {liste === null ? (
        <ActivityIndicator color={colors.primary} />
      ) : liste === "okunamadi" ? (
        <View style={styles.okunamadi} testID="kontrol-hasta-hizli-okunamadi">
          <Text style={styles.not}>{t("hasta.kapi.hizliOkunamadi")}</Text>
          <TouchableOpacity style={styles.ekle} onPress={() => { setListe(null); setDeneme((n) => n + 1); }} accessibilityRole="button"
            testID="kontrol-hasta-hizli-yeniden">
            <Text style={styles.ekleYazi}>{t("ortak.tekrarDene")}</Text>
          </TouchableOpacity>
        </View>
      ) : son.length === 0 ? (
        <Text style={styles.not}>{!myEmail ? kimlikIstemi(kimlikIstemiMetni(), op?.kimlikDbOkunamiyor) : S.bos}</Text>
      ) : (
        son.map((h) => {
          const sahip = sahipYazisi(t, h.owner, isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner"); // BG2
          return (
            <TouchableOpacity key={h.id} style={styles.satir} accessibilityRole="button"
              accessibilityLabel={[t("hasta.kapi.secEtiketi", { name: h.name }), sahip].filter(Boolean).join(", ")}
              onPress={() => { setSelectedPatient(secilenHasta(h)); onKapat(); }}>
              <View style={styles.metin}>
                <Text style={styles.ad} numberOfLines={1}>{h.name}</Text>
                {sahip ? <Text style={styles.tur} numberOfLines={1}>{sahip}</Text> : null}
              </View>
              {h.species ? <Text style={styles.tur}>{h.species}</Text> : null}
            </TouchableOpacity>
          );
        })
      )}
      <TouchableOpacity style={styles.ekle} onPress={() => { onKapat(); yeniKayitAc(); }} accessibilityRole="button"
        testID="kontrol-hasta-hizli-ekle">
        <Text style={styles.ekleYazi}>{S.ekle}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  kap: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.warning, backgroundColor: colors.panel },
  basSatir: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  baslik: { flex: 1, color: colors.text, fontSize: rf(13), fontWeight: "700" },
  kapat: { minHeight: touch.min, minWidth: touch.min, alignItems: "center", justifyContent: "center" },
  kapatYazi: { color: colors.textMuted, fontSize: rf(14), fontWeight: "700" },
  satir: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: touch.min, paddingHorizontal: spacing.md,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  metin: { flex: 1 },
  ad: { color: colors.text, fontSize: rf(13), fontWeight: "600" },
  tur: { color: colors.textSubtle, fontSize: rf(11) },
  not: { color: colors.textSubtle, fontSize: rf(12) },
  okunamadi: { gap: spacing.xs },
  ekle: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md },
  ekleYazi: { color: colors.primary, fontSize: rf(13), fontWeight: "700" },
});
