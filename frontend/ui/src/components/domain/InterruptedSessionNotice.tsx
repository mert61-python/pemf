// Author: mertaygn, cglrgrkn
/**
 * BG79 · Y777 (2) — YARIDA KALAN SEANSIN TEK SATIRI (Ana Ekran + Seans): "Boncuk'un seansı yarıda kaldı, 41 sn sürdü."
 *
 * Elektrik kesilince ya da bilgisayar kapanınca süren seans yarıda kalır; kullanıcı bunu yalnız Geçmiş'e bakarsa görüyordu. Satır yalnız
 * BİLDİRİR: seansı yeniden başlatmaz, bobin sürmez. ✕ → sunucu "görüldü" yazar, bir daha söylenmez; kayıt Geçmiş'te kalır.
 *
 * GEÇ GELEN VERİ (S-242.5): açılışta sunucu henüz hazır değildir → bağlantı gelince, ekran boşa çıkınca ve profil değişince yeniden okunur.
 * Okunamayan yanıt = satır yok. `showName` false iken (kimlik seçilmedi / kilitli) hayvanın adı YAZILMAZ — Ana Ekran kartlarıyla aynı kural.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { History } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { inResearchProfile } from "@/services/activeProfile";
import { apiGet, apiPost } from "@/services/apiClient";
import { CloseButton } from "@/components/ui/CloseButton";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useHeldSpace } from "@/hooks/useHeldSpace";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { genitive } from "@/utils/genitive";

interface InterruptedSession {
  id: number;
  patient_name?: string;
  driven_seconds: number;
}

interface Props {
  /** Ekran boşta mı (seans / enerjili bobin yok, tanıtım kapalı). Değilken satır çizilmez ve okunmaz. */
  idle: boolean;
  connected: boolean;
  profile: string | null;
  showName: boolean;
}

export function InterruptedSessionNotice({ idle, connected, profile, showName }: Props) {
  const { t } = useTranslation();
  const d = useDesign();
  const styles = useDesignStyles(createStyles);
  const [session, setSession] = useState<InterruptedSession | null>(null);
  const dismissedId = useRef<number | null>(null);
  const { measure, hold, space } = useHeldSpace(!idle);

  useEffect(() => {
    setSession(null); // önceki profilin / bağlantının satırı yeni yanıt gelene dek kalmasın
    if (!idle) return undefined;
    let current = true;
    void apiGet<{ session?: InterruptedSession | null } | null>("/session/interrupted", null, { silent: true }).then((r) => {
      const s = r?.session;
      if (current && s && s.id !== dismissedId.current) setSession(s);
    });
    return () => {
      current = false;
    };
  }, [idle, connected, profile]);

  if (!idle || !session) return space;

  const minutes = Math.floor(session.driven_seconds / 60);
  const seconds = session.driven_seconds % 60;
  const sure = minutes > 0 ? t("seans.detay.sureDkSn", { m: minutes, s: seconds }) : t("seans.detay.sureSn", { s: seconds });
  const ad = showName ? (session.patient_name ?? "").trim() : "";
  const kimin = genitive(ad);
  const metin = kimin
    ? (inResearchProfile() ? t("seans.yaridaKalan.adliArastirma", { kimin, sure }) : t("seans.yaridaKalan.adli", { kimin, sure }))
    : ad ? (inResearchProfile() ? t("seans.yaridaKalan.eksizArastirma", { ad, sure }) : t("seans.yaridaKalan.eksiz", { ad, sure })) : (inResearchProfile() ? t("seans.yaridaKalan.adsizArastirma", { sure }) : t("seans.yaridaKalan.adsiz", { sure }));

  const dismiss = () => {
    dismissedId.current = session.id;
    hold();
    setSession(null);
    void apiPost(`/session/interrupted/${session.id}/seen`, {}, null, { silent: true });
  };

  return (
    <View style={styles.row} onLayout={measure} testID="yarida-kalan-seans" accessibilityLiveRegion="polite">
      <History color={colors.warn} size={d.control.icon} />
      <Text style={styles.text} testID="yarida-kalan-seans-metin">{metin}</Text>
      <CloseButton onPress={dismiss} label={inResearchProfile() ? t("seans.yaridaKalan.kapatArastirma") : t("seans.yaridaKalan.kapat")} testID="yarida-kalan-seans-kapat" />
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: d.space.md, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingLeft: d.layout.pad },
    text: { flex: 1, color: colors.text, fontSize: d.type.body, paddingVertical: d.space.sm },
  });
