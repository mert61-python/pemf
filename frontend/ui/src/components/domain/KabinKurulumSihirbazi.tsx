// Author: mertaygn, cglrgrkn
/**
 * KABİN KURULUM SİHİRBAZI (istem 136B G5b-3b, B1 İDEAL — UX1b envanteri "KURULUM SİHİRBAZINA 8", taslak `kalibrasyon-sonra-ideal`): kabin bir
 * kez kurulur — 1 Kamera · 2 Kabin işaretleri · 3 Kör bölge · 4 Örnek altlığı · 5 Alan kalibrasyonu; her adım bir ekran, altta sabit
 * [Geri] [İleri] (son adımda [Bitir]). Günlük kullanıcı "kalibrasyon" sözcüğünü görmez: kabin hazır değilse kartta TEK düğme "Kabini hazırla"
 * bu pencereyi açar. Adımların içeriği (kamera kartı, işaret denetimi, taban girişi, paket) çağıranın — istekler / durum orada TEK kaynak;
 * bu bileşen yalnız adım kabuğu: neredeyim (✓ biten · ● şimdiki), adım başlığı / açıklaması / durumu, gezinme. Bir adım İleri'yi KİLİTLEMEZ
 * (ör. alan kalibrasyonu zip'i sonra da yüklenebilir) — eksik olan adımın DURUM satırında söylenir; kabin hazır değilse kart yine söyler.
 */
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react-native";

import { PencereAcilDurdur, usePencereSurusKorumasi } from "@/components/domain/KabinServisi";
import { IconButton } from "@/components/ui/IconButton";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { colors, radius, rf, rs, spacing, touch } from "@/theme/tokens";

export interface KurulumAdimi {
  /** testID eki (`kabin-kurulum-adim-<anahtar>`). */
  anahtar: string;
  baslik: string;
  aciklama: string;
  /** Adımın şu anki durumu (ör. "9 / 9 işaret bulundu"); `iyi` yeşil, değilse uyarı rengi. Yoksa satır çizilmez. */
  durum?: { metin: string; iyi: boolean } | null;
  govde?: ReactNode;
}

export function KabinKurulumSihirbazi({ visible, adimlar, onKapat }: {
  visible: boolean;
  adimlar: KurulumAdimi[];
  /** Kapat (✕ / geri tuşu / perde) ve son adımda Bitir — çağıran durumu yeniden okur. */
  onKapat: () => void;
}) {
  const { t } = useTranslation();
  const [i, setI] = useState(0);
  // INC-B-23 (Y660): sürüş başlarsa web'de KENDİ ACİL DURDUR'u (pencerenin üstünde), native'de pencere kapanır — bkz. KabinServisi
  const acik = usePencereSurusKorumasi(visible, onKapat);
  const [acilDurdurYeri, setAcilDurdurYeri] = useState(0);
  // her açılışta baştan (yarım kalan kurulum yeniden açılınca adımlar sırayla gezilir; yapılanın durumu adımda görünür)
  useEffect(() => {
    if (visible) setI(0);
  }, [visible]);
  const sinir = Math.min(i, adimlar.length - 1);
  const adim = adimlar[sinir];
  const son = sinir === adimlar.length - 1;
  return (
    <>
      <ScrollableModalCard
        visible={acik && !!adim}
        onRequestClose={onKapat}
        // INC-B-23: perdeye dokunuş KAPATIR (yutulmuyordu — çıkış yalnız ✕ / Bitir / geri tuşuydu); çağıran durumu yeniden okur
        onBackdropPress={onKapat}
        maxWidth={rs(640)}
        testID="kabin-kurulum"
        altBosluk={acilDurdurYeri}
        accessibilityLabel={t("ai.kalibrasyon.kurulum.baslik")}
        contentStyle={s.icerik}
        header={
          <View style={s.bas}>
            <View style={s.basMetin}>
              <Text style={s.baslik} testID="kabin-kurulum-adim-no">
                {t("ai.kalibrasyon.kurulum.adimNo", { n: sinir + 1, toplam: adimlar.length })}
              </Text>
              <Text style={s.not}>{t("ai.kalibrasyon.kurulum.birKez")}</Text>
            </View>
            <IconButton label={t("ortak.kapat")} onPress={onKapat} testID="kabin-kurulum-kapat">
              <X size={rs(20)} color={colors.textMuted} />
            </IconButton>
          </View>
        }
        footer={
          <View style={s.alt}>
            <TouchableOpacity
              style={[s.dugme, s.ikincil, sinir === 0 && s.pasif, { minHeight: touch.min }]}
              onPress={() => setI(sinir - 1)}
              disabled={sinir === 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: sinir === 0 }}
              testID="kabin-kurulum-geri"
            >
              <Text style={[s.dugmeYazi, s.ikincilYazi]}>{t("ai.kalibrasyon.kurulum.geri")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.dugme, { minHeight: touch.min }]}
              onPress={son ? onKapat : () => setI(sinir + 1)}
              accessibilityRole="button"
              testID={son ? "kabin-kurulum-bitir" : "kabin-kurulum-ileri"}
            >
              <Text style={s.dugmeYazi}>{son ? t("ai.kalibrasyon.kurulum.bitir") : t("ai.kalibrasyon.kurulum.ileri")}</Text>
            </TouchableOpacity>
          </View>
        }
      >
        {adim ? (
          <View style={s.icerik} testID={`kabin-kurulum-adim-${adim.anahtar}`}>
            {/* neredeyim: biten adım ✓, şimdiki ● — INC-B-25 PUI-7 (Y660): değersiz `progressbar` rolü YOK (web'de progressbar çocukları
                sunumsal: adım adları ekran okuyucuda okunmuyordu); "Adım n / 5" başlıkta. */}
            <View style={s.adimlar}>
              {adimlar.map((a, j) => (
                <Text key={a.anahtar} style={[s.adimAdi, j === sinir && s.adimSimdi]}>
                  {j < sinir ? `✓ ${a.baslik}` : j === sinir ? `● ${a.baslik}` : `${j + 1} ${a.baslik}`}
                </Text>
              ))}
            </View>
            <Text style={s.adimBaslik}>{adim.baslik}</Text>
            <Text style={s.not}>{adim.aciklama}</Text>
            {adim.durum ? (
              <Text style={[s.durum, adim.durum.iyi ? s.iyi : s.uyari]} testID="kabin-kurulum-durum">
                {adim.durum.metin}
              </Text>
            ) : null}
            {adim.govde}
          </View>
        ) : null}
      </ScrollableModalCard>
      {/* INC-B-23 (Ö.4-Y8 deseni): pencere açıkken bobin sürülüyorsa ACİL DURDUR pencerenin ÜSTÜNDE ve basılabilir */}
      <PencereAcilDurdur acik={acik} onYer={setAcilDurdurYeri} />
    </>
  );
}

const s = StyleSheet.create({
  icerik: { gap: spacing.sm, paddingBottom: spacing.sm },
  bas: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  basMetin: { flex: 1 },
  baslik: { color: colors.text, fontSize: rf(17), fontWeight: "800" },
  not: { color: colors.textMuted, fontSize: rf(12) },
  adimlar: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  adimAdi: { color: colors.textMuted, fontSize: rf(12) },
  adimSimdi: { color: colors.text, fontWeight: "800" },
  adimBaslik: { color: colors.text, fontSize: rf(14), fontWeight: "800" },
  durum: { fontSize: rf(12), fontWeight: "700" },
  iyi: { color: colors.success },
  uyari: { color: colors.warning },
  alt: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.xs },
  dugme: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  ikincil: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border },
  pasif: { opacity: 0.5 },
  dugmeYazi: { color: "#04121F", fontWeight: "800", fontSize: rf(13) },
  ikincilYazi: { color: colors.textMuted },
});
