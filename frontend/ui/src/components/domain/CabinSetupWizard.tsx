// Author: mertaygn, cglrgrkn
/**
 * KABİN KURULUM SİHİRBAZI (istem 136B G5b-3b, B1 İDEAL — UX1b envanteri "KURULUM SİHİRBAZINA 8", taslak `kalibrasyon-sonra-ideal`): kabin bir
 * kez kurulur — 1 Kamera · 2 Kabin işaretleri · 3 Kör bölge · 4 Örnek altlığı · 5 Alan kalibrasyonu; her adım bir ekran, altta sabit
 * [Geri] [İleri] (son adımda [Bitir]). Günlük kullanıcı "kalibrasyon" sözcüğünü görmez: kabin hazır değilse kartta TEK düğme "Kabini hazırla"
 * bu pencereyi açar. Adımların içeriği (kamera kartı, işaret denetimi, taban girişi, paket) çağıranın — istekler / durum orada TEK kaynak;
 * bu bileşen yalnız adım kabuğu: neredeyim (✓ biten · ● şimdiki), adım başlığı / açıklaması / durumu, gezinme. Bir adım İleri'yi KİLİTLEMEZ
 * (ör. alan kalibrasyonu zip'i sonra da yüklenebilir) — eksik olan adımın DURUM satırında söylenir; kabin hazır değilse kart yine söyler.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";

import { CABIN_DIALOG_WIDTH, CabinDialogHeader, usePencereSurusKorumasi } from "@/components/domain/CabinService";
import { Button } from "@/components/ui/Button";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { StepBar } from "@/components/ui/StepBar";
import { useDesignStyles } from "@/hooks/useDesign";
import { withinTapGuard } from "@/hooks/useTapGuard";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";

export interface KurulumAdimi {
  /** testID eki (`kabin-kurulum-adim-<anahtar>`). */
  anahtar: string;
  baslik: string;
  aciklama: string;
  /** Adımın şu anki durumu (ör. "9 / 9 işaret bulundu"); `iyi` yeşil, değilse uyarı rengi. Yoksa satır çizilmez. */
  durum?: { metin: string; iyi: boolean } | null;
  /** Geçilse de bitmiş sayılmaz (ör. kamera bağlı değil); verilmezse `durum.iyi` söyler. */
  eksik?: boolean;
  govde?: ReactNode;
}

export function CabinSetupWizard({ visible, adimlar, onKapat }: {
  visible: boolean;
  adimlar: KurulumAdimi[];
  /** Kapat (✕ / geri tuşu / perde) ve son adımda Bitir — çağıran durumu yeniden okur. */
  onKapat: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [i, setI] = useState(0);
  /** Son adıma geçiren «İleri»nin yerine «Bitir» gelir → çift basışın ikincisi son adım okunmadan pencereyi kapatmasın (2.4.5). */
  const ilerlendi = useRef(-Infinity);
  // INC-B-23 (Y660): sürüş başlarsa web'de kabuğun ACİL DURDUR'u pencerenin üstünde, telefon uygulamasında pencere kapanır — bkz. CabinService
  const acik = usePencereSurusKorumasi(visible, onKapat);
  // her açılışta baştan (yarım kalan kurulum yeniden açılınca adımlar sırayla gezilir; yapılanın durumu adımda görünür)
  useEffect(() => {
    if (visible) setI(0);
  }, [visible]);
  const sinir = Math.min(i, adimlar.length - 1);
  const adim = adimlar[sinir];
  const son = sinir === adimlar.length - 1;
  return (
    <ScrollableModalCard
      visible={acik && !!adim}
      onRequestClose={onKapat}
      // INC-B-23: perdeye dokunuş KAPATIR (yutulmuyordu — çıkış yalnız ✕ / Bitir / geri tuşuydu); çağıran durumu yeniden okur
      onBackdropPress={onKapat}
      maxWidth={CABIN_DIALOG_WIDTH}
      testID="kabin-kurulum"
      accessibilityLabel={t("ai.kalibrasyon.kurulum.baslik")}
      header={
        <CabinDialogHeader
          title={t("ai.kalibrasyon.kurulum.adimNo", { n: sinir + 1, toplam: adimlar.length })} titleTestID="kabin-kurulum-adim-no"
          hint={t("ai.kalibrasyon.kurulum.birKez")} onClose={onKapat} closeTestID="kabin-kurulum-kapat"
        />
      }
      footer={
        <View style={s.footer}>
          <Button variant="secondary" size="lg" label={t("ai.kalibrasyon.kurulum.geri")} onPress={() => setI(sinir - 1)} disabled={sinir === 0} testID="kabin-kurulum-geri" />
          {/* Adım başına ayrı düğme: art arda [İleri] basışı çift dokunuş korumasına takılıp yutulmaz. */}
          <Button
            key={sinir}
            label={son ? t("ai.kalibrasyon.kurulum.bitir") : t("ai.kalibrasyon.kurulum.ileri")}
            onPress={son ? () => { if (!withinTapGuard(ilerlendi.current)) onKapat(); } : () => { ilerlendi.current = Date.now(); setI(sinir + 1); }}
            testID={son ? "kabin-kurulum-bitir" : "kabin-kurulum-ileri"}
          />
        </View>
      }
    >
      {adim ? (
        <View style={s.body} testID={`kabin-kurulum-adim-${adim.anahtar}`}>
          {/* neredeyim — INC-B-25 PUI-7 (Y660): değersiz `progressbar` rolü YOK (web'de progressbar çocukları sunumsal: adım adları ekran
              okuyucuda okunmuyordu); çizgi "Adım n / 5" ile şimdiki adımın adını okur. */}
          <StepBar
            names={adimlar.map((a) => a.baslik)} current={sinir + 1} testID="kabin-kurulum-adimlar"
            unfinished={adimlar.flatMap((a, n) => (a.eksik ?? a.durum?.iyi === false ? [n + 1] : []))}
            label={`${t("ai.kalibrasyon.kurulum.adimNo", { n: sinir + 1, toplam: adimlar.length })}: ${adim.baslik}`}
          />
          <Text style={s.title} accessibilityRole="header">{adim.baslik}</Text>
          <Text style={s.hint}>{adim.aciklama}</Text>
          {adim.durum ? (
            <Text style={[s.status, adim.durum.iyi ? s.good : s.warn]} testID="kabin-kurulum-durum">
              {adim.durum.metin}
            </Text>
          ) : null}
          {adim.govde}
        </View>
      ) : null}
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    body: { gap: d.space.md },
    title: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    hint: { color: colors.textSecondary, fontSize: d.type.body },
    status: { fontSize: d.type.body, fontWeight: "500" },
    good: { color: colors.good },
    warn: { color: colors.warn },
    footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: d.space.md },
  });
