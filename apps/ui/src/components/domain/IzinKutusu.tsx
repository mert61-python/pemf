// Author: mertaygn, cglrgrkn
/**
 * UX-102 + TEL-2 (istem 136B G5-AI): mikrofon / kamera izni.
 * ÖNCE: mikrofon reddinde yalnız 3 sn'lik "Mikrofon izni gerekli." tostu; kamera reddinde (AI Pro) HİÇBİR şey; izin penceresinden
 * önce neden istendiği söylenmiyordu. SONRA: izin istenmeden önce tek satır NEDEN (`IzinNedeni`); reddedilince KALICI kutu +
 * [Telefon ayarlarını aç] (`Linking.openSettings`) + [Kapat]. Web'de ayar düğmesi yok → tarayıcı kilit simgesi ipucu.
 * Aynı kalıp iki izin için (TEL-2). Uygulama manifestindeki izin metni (app.json) D'nin — öneri raporda.
 */
import { useState } from "react";
import { Linking, Platform, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { colors, spacing, typography } from "@/theme/tokens";

export type IzinTuru = "mikrofon" | "kamera";

export function useIzinRed() {
  const [red, setRed] = useState<IzinTuru | null>(null);
  return { red, reddet: setRed, kapat: () => setRed(null) };
}

export function IzinNedeni({ tur }: { tur: IzinTuru }) {
  const { t } = useTranslation();
  return (
    <Text testID={`izin-nedeni-${tur}`} style={{ color: colors.textMuted, fontSize: typography.small, marginTop: spacing.xs }}>
      {tur === "mikrofon" ? t("ai.izin.mikrofonNeden") : t("ai.izin.kameraNeden")}
    </Text>
  );
}

export function IzinKutusu({ tur, onKapat }: { tur: IzinTuru | null; onKapat: () => void }) {
  const { t } = useTranslation();
  if (!tur) return null;
  const web = Platform.OS === "web";
  return (
    <View
      testID="izin-kutusu"
      accessibilityRole="alert"
      style={{ borderWidth: 1, borderColor: colors.warning, borderRadius: 8, padding: spacing.sm, marginTop: spacing.sm, gap: spacing.xs }}
    >
      <Text style={{ color: colors.text, fontSize: typography.small, fontWeight: "600" }}>
        {tur === "mikrofon" ? t("ai.izin.mikrofonRed") : t("ai.izin.kameraRed")}
      </Text>
      {web ? <Text style={{ color: colors.textMuted, fontSize: typography.small }}>{t("ai.izin.webIpucu")}</Text> : null}
      <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
        {!web ? (
          <Button size="sm" variant="primary" label={t("ai.izin.ayarlariAc")} onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        ) : null}
        <Button size="sm" variant="secondary" label={t("ai.izin.kapat")} onPress={onKapat} />
      </View>
    </View>
  );
}
