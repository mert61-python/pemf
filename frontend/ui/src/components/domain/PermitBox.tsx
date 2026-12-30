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
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { getRecordingPermissionsAsync } from "expo-audio";
import { useTranslation } from "react-i18next";
import { Camera, Mic, TriangleAlert } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { useBringIntoView } from "@/context/ScrollToContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { backendBuMakinede } from "@/services/backendPlace";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

export type IzinTuru = "mikrofon" | "kamera";

/** `red`: her rette YENİ nesne — kutu açıkken yeniden basan kullanıcıya da kutu gösterilir. */
export function useIzinRed() {
  const [red, setRed] = useState<{ tur: IzinTuru } | null>(null);
  return { red, reddet: (tur: IzinTuru) => setRed({ tur }), kapat: () => setRed(null) };
}

/** Mikrofon izni verilmiş mi — okunamıyorsa (eski tarayıcı) null. Web'de tarayıcıya doğrudan sorulur: `expo-audio`nun sorgusu orada izin
 *  henüz istenmemişken izni İSTİYOR (GK6 YENİ-5: ses bölümü açılınca, neden yazmadan mikrofon penceresi açılıyordu). */
async function mikrofonIzni(): Promise<boolean | null> {
  try {
    if (Platform.OS === "web") return (await navigator.permissions.query({ name: "microphone" })).state === "granted";
    return (await getRecordingPermissionsAsync()).granted;
  } catch {
    return null;
  }
}

/** İzin istenmeden önce tek satır neden. Kamerada çağıran, izin varken çizmez; mikrofonda izin durumu burada okunur (K-b22 #18: izin çoktan
 *  verilmişken de her açılışta "izin istenir" yazıyordu). Kayıt bitince satır yeniden kurulur → yeni verilen izin de görülür. */
export function IzinNedeni({ tur }: { tur: IzinTuru }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [gerekli, setGerekli] = useState(tur === "kamera");
  useEffect(() => {
    if (tur === "kamera") return undefined;
    let iptal = false;
    void mikrofonIzni().then((verildi) => { if (!iptal) setGerekli(verildi !== true); });
    return () => { iptal = true; };
  }, [tur]);
  if (!gerekli) return null;
  const Simge = tur === "mikrofon" ? Mic : Camera;
  return (
    <View style={s.neden}>
      <Simge color={colors.textSecondary} size={s.kucukSimge.width} />
      <Text testID={`izin-nedeni-${tur}`} style={s.nedenMetni}>{tur === "mikrofon" ? t("ai.izin.mikrofonNeden") : t("ai.izin.kameraNeden")}</Text>
    </View>
  );
}

/** 2.4.5 #4: kutu, basılan düğmenin ekranında ama görünen parçanın dışında açılıyordu → sayfa kutuya kayar. */
export function PermitBox({ red, onKapat }: { red: { tur: IzinTuru } | null; onKapat: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const kutu = useBringIntoView(red);
  if (!red) return null;
  const { tur } = red;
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
    <View ref={kutu} testID="izin-kutusu" accessibilityRole="alert" style={s.kutu}>
      <View style={s.ileti}>
        <TriangleAlert color={colors.warn} size={s.simge.width} />
        <View style={s.metinler}>
          <Text style={s.baslik}>{ileti}</Text>
          {ipuclari.map((ipucu) => <Text key={ipucu} style={s.ipucu}>{ipucu}</Text>)}
        </View>
      </View>
      <View style={s.dugmeler}>
        {!web ? <Button size="sm" variant="secondary" label={t("ai.izin.ayarlariAc")} onPress={() => { Linking.openSettings().catch(() => undefined); }} /> : null}
        <Button size="sm" variant="secondary" label={t("ai.izin.kapat")} onPress={onKapat} />
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    neden: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    kucukSimge: { width: d.type.body },
    nedenMetni: { flex: 1, color: colors.textSecondary, fontSize: d.type.small },
    kutu: { gap: d.space.md, padding: d.space.md, borderWidth: 1, borderColor: colors.warnLine, borderRadius: radius.panel, backgroundColor: colors.warnSoft },
    ileti: { flexDirection: "row", gap: d.space.md },
    simge: { width: d.control.icon },
    metinler: { flex: 1, gap: d.space.xs },
    baslik: { color: colors.warn, fontSize: d.type.body, fontWeight: "600" },
    ipucu: { color: colors.text, fontSize: d.type.small },
    dugmeler: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
  });
