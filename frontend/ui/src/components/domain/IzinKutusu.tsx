// Author: mertaygn, cglrgrkn
/**
 * UX-102 + TEL-2 (istem 136B G5-AI): mikrofon / kamera izni.
 * ÖNCE: mikrofon reddinde yalnız 3 sn'lik "Mikrofon izni gerekli." tostu; kamera reddinde (AI Pro) HİÇBİR şey; izin penceresinden
 * önce neden istendiği söylenmiyordu. SONRA: izin istenmeden önce tek satır NEDEN (`IzinNedeni`); reddedilince KALICI kutu +
 * [Telefon ayarlarını aç] (`Linking.openSettings`) + [Kapat]. Web'de ayar düğmesi yok → tarayıcı kilit simgesi ipucu.
 * Aynı kalıp iki izin için (TEL-2). Uygulama manifestindeki izin metni (app.json) D'nin — öneri raporda.
 * INC-B-11 (istem 136B G5-AI3): web kolu masaüstü uygulamasında (Tauri / WebView2, backend BU makinede — `backendBuMakinede`, Ayarlar
 * yedeği / dosyaIndir ile AYNI ölçüt) uygulanamayan iki yönerge veriyordu ("Telefon ayarlarından…" + "adres çubuğundaki kilit…").
 * Telefon metni yalnız telefonda; masaüstünde Windows gizlilik ayarı + yeniden açma; tarayıcıda (LAN) kilit simgesi ipucu.
 */
import { useEffect, useState } from "react";
import { Linking, Platform, Text, View } from "react-native";
import { getRecordingPermissionsAsync } from "expo-audio";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { backendBuMakinede } from "@/services/backendKonumu";
import { colors, spacing, typography } from "@/theme/tokens";

export type IzinTuru = "mikrofon" | "kamera";

export function useIzinRed() {
  const [red, setRed] = useState<IzinTuru | null>(null);
  return { red, reddet: setRed, kapat: () => setRed(null) };
}

/** Mikrofon izni verilmiş mi — soramıyorsa (eski tarayıcı) null. */
async function mikrofonIzni(): Promise<boolean | null> {
  try {
    return (await getRecordingPermissionsAsync()).granted;
  } catch {
    return null;
  }
}

/** İzin istenmeden önce tek satır neden. Kamerada çağıran, izin varken çizmez; mikrofonda izin durumu burada okunur (K-b22 #18: izin çoktan
 *  verilmişken de her açılışta "izin istenir" yazıyordu). Kayıt bitince satır yeniden kurulur → yeni verilen izin de görülür. */
export function IzinNedeni({ tur }: { tur: IzinTuru }) {
  const { t } = useTranslation();
  const [gerekli, setGerekli] = useState(tur === "kamera");
  useEffect(() => {
    if (tur === "kamera") return undefined;
    let iptal = false;
    void mikrofonIzni().then((verildi) => { if (!iptal) setGerekli(verildi !== true); });
    return () => { iptal = true; };
  }, [tur]);
  if (!gerekli) return null;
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
  const mikrofon = tur === "mikrofon";
  const ileti = web
    ? (mikrofon ? t("ai.izin.mikrofonRedWeb") : t("ai.izin.kameraRedWeb"))
    : (mikrofon ? t("ai.izin.mikrofonRed") : t("ai.izin.kameraRed"));
  // INC-B-13 (erken inceleme B:G5-AI3): `backendBuMakinede` masaüstü kabuğunu (Tauri / WebView2) aynı makinedeki TARAYICIDAN
  // (başlatıcının tarayıcıya düşüş yolu, localhost) ayıramaz — ikisinde de Windows satırının ALTINDA tarayıcı ipucu da gösterilir.
  const ipuclari = !web
    ? []
    : backendBuMakinede()
      ? [mikrofon ? t("ai.izin.masaustuMikrofon") : t("ai.izin.masaustuKamera"), t("ai.izin.webIpucu")]
      : [t("ai.izin.webIpucu")];
  return (
    <View
      testID="izin-kutusu"
      accessibilityRole="alert"
      style={{ borderWidth: 1, borderColor: colors.warning, borderRadius: 8, padding: spacing.sm, marginTop: spacing.sm, gap: spacing.xs }}
    >
      <Text style={{ color: colors.text, fontSize: typography.small, fontWeight: "600" }}>{ileti}</Text>
      {ipuclari.map((ipucu) => (
        <Text key={ipucu} style={{ color: colors.textMuted, fontSize: typography.small }}>{ipucu}</Text>
      ))}
      <View style={{ flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" }}>
        {!web ? (
          <Button size="sm" variant="primary" label={t("ai.izin.ayarlariAc")} onPress={() => { Linking.openSettings().catch(() => undefined); }} />
        ) : null}
        <Button size="sm" variant="secondary" label={t("ai.izin.kapat")} onPress={onKapat} />
      </View>
    </View>
  );
}
