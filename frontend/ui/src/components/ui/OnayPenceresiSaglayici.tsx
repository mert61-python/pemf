// Author: mertaygn, cglrgrkn
/**
 * UYGULAMA İÇİ ONAY / UYARI PENCERESİ — YH-A4 (Tezgâh-2 listesi 4). Ayrıntı: `services/onayKoprusu.ts`.
 *
 * Kök düzende (`app/_layout.tsx`) bir kez takılır; `platformConfirm` / `platformAlert` (web) buraya düşer. İstekler SIRAYLA
 * gösterilir (aynı anda gelen ikinci soru birincinin yanıtını ezmez). Esc / geri tuşu = "Vazgeç" (onay türünde false).
 * MENÜ / PANEL ALTINDA KALMAZ (BG3, BG95): RN-web Modal'ı body'ye TAKILDIĞI anda eklenir ve hepsi aynı z-index'tedir → sonra takılan üstte
 * kalır. Kart bu yüzden yalnız SORU VARKEN ve her soru için yeniden (`key`) takılır; kökte hazır bekletilirse açık menünün arkasında kalır.
 * TEHLİKELİ (TG 3): geri alınamaz silmede onay düğmesi kırmızıdır; İptal her soruda onayla eşit boydadır.
 * ⚠️ ACİL DURDUR bu pencerenin ALTINDA KALMAZ: kayan ACİL DURDUR `document.body` portalıyla her RN-web Modal'ının üstündedir
 * (`UstKatman.web.tsx`, D1.E05 · İG-6.6); bu pencere de sıradan bir Modal'dır (Ö.4-Y8: STOP hiçbir pencereye bağlanmaz).
 * Sağlayıcı sökülürse bekleyen sorular "vazgeç" (false) ile çözülür — askıda söz kalmaz.
 * TANITIM (INC-A-69 (1)): tanıtım açılıp kapanınca bekleyen ONAYLAR "vazgeç" ile kapanır (örnek ekranın sorusu gerçek ekranda yanıtlanmaz;
 * ağ tarafındaki kesin karar `platformConfirm`'dedir). UYARILAR kalır: okunmamış bir durdurma uyarısı kaybolmaz.
 * KISA EKRAN (YH-B1 kapı bulgusu, test_modal_kaydirilabilir_kapisi): kart ortak `ScrollableModalCard` — başlık ve eylem satırı
 * SABİT, gövde kaydırılır; uzun metinde / yatay telefonda Vazgeç / Onay ekran dışına itilmez. Perde dokunuşu KAPATMAZ (onay
 * kazara verilmez / geçilmez); Esc / geri tuşu = Vazgeç.
 */
import { ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";
import { OnayIstegi, setOnayIsleyici } from "@/services/onayKoprusu";
import { tanitimGecidiNesli, tanitimGecidiniDinle } from "@/services/tanitimGecidi";

interface Bekleyen extends OnayIstegi {
  id: number;
  /** Sorulduğu andaki tanıtım nesli. */
  nesil: number;
  coz: (deger: boolean) => void;
}

export function OnayPenceresiSaglayici({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [kuyruk, setKuyruk] = useState<Bekleyen[]>([]);
  const kuyrukRef = useRef<Bekleyen[]>([]);
  kuyrukRef.current = kuyruk;
  const sayac = useRef(0);

  const ac = useCallback(
    (istek: OnayIstegi) =>
      new Promise<boolean>((coz) => {
        sayac.current += 1;
        const id = sayac.current;
        const nesil = tanitimGecidiNesli();
        setKuyruk((k) => [...k, { ...istek, id, nesil, coz }]);
      }),
    [],
  );

  useEffect(() => {
    setOnayIsleyici(ac);
    return () => {
      setOnayIsleyici(null);
      for (const b of kuyrukRef.current) b.coz(false);
    };
  }, [ac]);

  const nesil = useSyncExternalStore(tanitimGecidiniDinle, tanitimGecidiNesli, tanitimGecidiNesli);
  useEffect(() => {
    const eski = kuyruk.filter((b) => b.tur === "onay" && b.nesil !== nesil);
    if (eski.length === 0) return;
    for (const b of eski) b.coz(false);
    setKuyruk((k) => k.filter((b) => !eski.includes(b)));
  }, [kuyruk, nesil]);

  const ust = kuyruk[0];
  const kapat = (deger: boolean) => {
    if (!ust) return;
    ust.coz(deger);
    setKuyruk((k) => k.filter((b) => b.id !== ust.id));
  };
  const uyari = ust?.tur === "uyari";

  return (
    <>
      {children}
      {ust ? (
        <ScrollableModalCard
          key={ust.id}
          visible
          onRequestClose={() => kapat(uyari)}
          maxWidth={rs(440)}
          testID="onay-penceresi-kart"
          header={
            <View accessibilityRole="alert" testID="onay-penceresi">
              <Text style={styles.baslik} testID="onay-penceresi-baslik">{ust.baslik}</Text>
            </View>
          }
          footer={
            <View style={styles.satirBtn}>
              {uyari ? null : (
                <TouchableOpacity style={styles.ikincil} onPress={() => kapat(false)} accessibilityRole="button"
                  testID="onay-penceresi-vazgec">
                  <Text style={styles.ikincilText}>{t("ortak.iptal")}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={[styles.birincil, ust.tehlikeli && styles.tehlikeli]} onPress={() => kapat(true)}
                accessibilityRole="button" testID="onay-penceresi-onay">
                <Text style={[styles.birincilText, ust.tehlikeli && styles.tehlikeliText]}>
                  {uyari ? t("ortak.kapat") : ust.onayEtiketi || t("ortak.onayla")}
                </Text>
              </TouchableOpacity>
            </View>
          }
        >
          {ust.govde ? <Text style={styles.metin} testID="onay-penceresi-govde">{ust.govde}</Text> : null}
        </ScrollableModalCard>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  baslik: { color: colors.text, fontSize: rf(16), fontWeight: "800" },
  metin: { color: colors.textMuted, fontSize: rf(13), lineHeight: rf(19) },
  satirBtn: { flexDirection: "row", gap: spacing.sm },
  birincil: { flex: 1, backgroundColor: colors.cyan, borderRadius: radius.md, paddingVertical: rs(11), alignItems: "center",
              minHeight: touch.min, justifyContent: "center" },
  birincilText: { color: "#04121F", fontWeight: "800", fontSize: rf(13), textAlign: "center" },
  tehlikeli: { backgroundColor: colors.dangerStrong },
  tehlikeliText: { color: colors.white },
  ikincil: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: rs(11), alignItems: "center",
             minHeight: touch.min, minWidth: touch.min, justifyContent: "center" }, // UX-112: dar İptal ≥ 44
  ikincilText: { color: colors.text, fontWeight: "800", fontSize: rf(13), textAlign: "center" },
});
