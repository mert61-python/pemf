// Author: mertaygn, cglrgrkn
/**
 * UYGULAMA İÇİ ONAY / UYARI PENCERESİ — YH-A4 (Tezgâh-2 listesi 4). Ayrıntı: `services/onayKoprusu.ts`.
 *
 * Kök düzende (`app/_layout.tsx`) bir kez takılır; `platformConfirm` / `platformAlert` (web) buraya düşer. İstekler SIRAYLA
 * gösterilir (aynı anda gelen ikinci soru birincinin yanıtını ezmez). Esc / geri tuşu = "Vazgeç" (onay türünde false).
 * MENÜ / PANEL ALTINDA KALMAZ (BG3, BG95): RN-web Modal'ı body'ye TAKILDIĞI anda eklenir ve hepsi aynı z-index'tedir → sonra takılan üstte
 * kalır. Kart bu yüzden yalnız SORU VARKEN ve her soru için yeniden (`key`) takılır; kökte hazır bekletilirse açık menünün arkasında kalır.
 * TEHLİKELİ (TG 3): geri alınamaz işte onay düğmesi kırmızıdır; İptal her soruda onayla eşit boydadır. Görünüş tasarım s. 18: başlıkta simge
 * (silmede çöp kutusu, öteki geri alınamaz işte uyarı üçgeni), dipte düğmeler sağda, telefonda yarı yarıya.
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
import { StyleSheet, Text, View } from "react-native";
import { CircleQuestionMark, Info, Trash2, TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { tintIcon } from "@/components/ui/tintIcon";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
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
  const s = useDesignStyles(createStyles);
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
  const deletes = ust?.tehlikeli === true && ust.onayEtiketi === t("ortak.sil");

  return (
    <>
      {children}
      {ust ? (
        <ScrollableModalCard
          key={ust.id}
          visible
          onRequestClose={() => kapat(uyari)}
          testID="onay-penceresi-kart"
          header={
            <View style={s.header} accessibilityRole="alert" testID="onay-penceresi">
              {tintIcon(deletes ? <Trash2 /> : ust.tehlikeli ? <TriangleAlert /> : uyari ? <Info /> : <CircleQuestionMark />, ust.tehlikeli ? colors.dangerText : colors.accent, s.icon.width)}
              <Text style={s.title} testID="onay-penceresi-baslik">{ust.baslik}</Text>
            </View>
          }
          footer={
            <View style={s.actions}>
              {uyari ? null : (
                <View style={s.action}>
                  <Button label={t("ortak.iptal")} variant="secondary" size="lg" block onPress={() => kapat(false)} testID="onay-penceresi-vazgec" />
                </View>
              )}
              <View style={s.action}>
                <Button
                  label={uyari ? t("ortak.kapat") : ust.onayEtiketi || t("ortak.onayla")}
                  icon={deletes ? <Trash2 /> : undefined}
                  variant={ust.tehlikeli ? "danger" : "primary"}
                  size="lg"
                  block
                  onPress={() => kapat(true)}
                  testID="onay-penceresi-onay"
                />
              </View>
            </View>
          }
        >
          {ust.govde ? <Text style={s.text} testID="onay-penceresi-govde">{ust.govde}</Text> : null}
        </ScrollableModalCard>
      ) : null}
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    icon: { width: d.control.icon + 7 },
    title: { flex: 1, color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    text: { color: colors.text, fontSize: d.type.body, lineHeight: Math.round(d.type.body * 1.45) },
    actions: { flexDirection: "row", justifyContent: "flex-end", gap: d.space.md },
    action: d.phone ? { flex: 1 } : { minWidth: 136, maxWidth: "60%" },
  });
