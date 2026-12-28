// Author: mertaygn, cglrgrkn
/**
 * SENSÖR KONUMU FORMU — Y308 (sahip 19-11): kabin sensörünün (MLX) konumu İSTEĞE BAĞLI. Sol çıkıntıdan cm + ön çıkıntıdan cm + tabandan
 * yükseklik cm + isteğe bağlı not → "Kaydet" (konumlu) ya da "Serbest (konumsuz)". Seans sonrası kullanımda başlangıç saati de seçilir.
 * Ölçü kuralı Doğrula'nınkiyle AYNI (çıkıntı kenarından). Modal DEĞİL (satır içi) — masaüstü + telefon aynı; ACİL DURDUR'u örtmez.
 * TR klavyede ondalık virgül kabul edilir ("2,5").
 * BG5: önceki konum kutulara dolu gelir; boş ya da sayı olmayan kutu sıfır sayılmaz, adıyla söylenir ve kaydedilmez.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors, rf, rs, spacing, touch } from "@/theme/tokens";
import { inResearchProfile } from "@/services/activeProfile";
import { measureText } from "@/utils/measureText";
import type { HazirNokta, SensorKonumuGovde, SensorKonumuKaydi } from "@/services/sensorKonumu";

const sayi = (s: string) => Number(String(s).trim().replace(",", "."));
const sayiYok = (s: string) => s.trim() === "" || !Number.isFinite(sayi(s));
const saatMetni = (epoch: number) => new Date(epoch * 1000).toTimeString().slice(0, 8);
const sayiMetni = (v: number | null | undefined) => (v === null || v === undefined ? "" : measureText(v));

/** "SS:DD(:ss)" → `tabanEpoch` gününde epoch (saniye); geçersizse null. */
export function saattenEpoch(saat: string, tabanEpoch: number): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(saat);
  if (!m) return null;
  const [h, dk, sn] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || dk > 59 || sn > 59) return null;
  const d = new Date(tabanEpoch * 1000);
  d.setHours(h, dk, sn, 0);
  return d.getTime() / 1000;
}

export function SensorKonumuFormu({
  onKaydet,
  onVazgec,
  ilk = null,
  tasindi = false,
  baslangicTabani,
  hazir = [],
  testID = "sensor-konumu-formu",
}: {
  /** Gövdeyi gönderir; hata metni döner (başarıda null). */
  onKaydet: (govde: SensorKonumuGovde) => Promise<string | null>;
  onVazgec: () => void;
  /** Düzeltilen giriş ya da canlıda önceki konum (alanlar dolu gelir). */
  ilk?: SensorKonumuKaydi | null;
  /** Canlıda önceki konum varsa düğme "Sensörü taşıdım". */
  tasindi?: boolean;
  /** Seans SONRASI: başlangıç saati seçilir (seansın başladığı gün / an). Verilmezse sunucu saati (canlı). */
  baslangicTabani?: number;
  /** FK K1 d2: tezgâh MLX planının hazır noktaları (sırayla) — dokununca sol / ön / yükseklik + not (= nokta adı) dolar. Boşsa çizilmez. */
  hazir?: HazirNokta[];
  testID?: string;
}) {
  const { t, i18n } = useTranslation();
  const dil: "tr" | "en" = i18n.language === "en" ? "en" : "tr";
  const [sol, setSol] = useState(sayiMetni(ilk?.sol_cm));
  const [on, setOn] = useState(sayiMetni(ilk?.on_cm));
  const [yuk, setYuk] = useState(sayiMetni(ilk?.yukseklik_cm));
  const [not, setNot] = useState(ilk?.not_metni ?? "");
  const [saat, setSaat] = useState(
    baslangicTabani !== undefined ? saatMetni(ilk?.zaman_epoch ?? baslangicTabani) : "",
  );
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  // GEÇ GELEN VERİ: önceki konum form açıldıktan sonra gelirse, henüz bir şey yazılmadıysa kutular o zaman dolar.
  const yazildi = useRef(false);
  const ilkKimlik = useRef(ilk?.id);
  useEffect(() => {
    if (ilk?.id === ilkKimlik.current) return;
    ilkKimlik.current = ilk?.id;
    if (yazildi.current) return;
    setSol(sayiMetni(ilk?.sol_cm));
    setOn(sayiMetni(ilk?.on_cm));
    setYuk(sayiMetni(ilk?.yukseklik_cm));
  }, [ilk]);

  const gonder = async (serbest: boolean) => {
    const eksik = serbest ? [] : [
      { ad: t("kontrol.kabinSensoru.konum.sol"), deger: sol },
      { ad: t("kontrol.kabinSensoru.konum.on"), deger: on },
      { ad: t("kontrol.kabinSensoru.konum.yukseklik"), deger: yuk },
    ].filter((k) => sayiYok(k.deger)).map((k) => k.ad);
    if (eksik.length > 0) {
      setHata(t("kontrol.kabinSensoru.konum.kutuBos", { alanlar: eksik.join(" · "), serbest: t("kontrol.kabinSensoru.konum.serbest") }));
      return;
    }
    const govde: SensorKonumuGovde = serbest
      ? { serbest: true, notMetni: not.trim() }
      : { serbest: false, solCm: sayi(sol), onCm: sayi(on), yukseklikCm: sayi(yuk), notMetni: not.trim() };
    if (baslangicTabani !== undefined) {
      const z = saattenEpoch(saat, baslangicTabani);
      if (z === null) {
        setHata(t("kontrol.kabinSensoru.konum.saatGecersiz"));
        return;
      }
      govde.zamanEpoch = z;
    }
    setMesgul(true);
    setHata(null);
    const h = await onKaydet(govde);
    setMesgul(false);
    if (h) setHata(h);
  };

  /** BG61: plan noktaları kedinin organlarıyla adlı; araştırmada (petri, fantom) aynı nokta yeriyle anılır. */
  const noktaAdi = (n: HazirNokta, i: number): string => inResearchProfile()
    ? t("kontrol.kabinSensoru.konum.noktaYeri", { no: i + 1, sol: measureText(n.sol_cm), on: measureText(n.on_cm) })
    : n.ad[dil] || n.ad.tr;
  const hazirSec = (n: HazirNokta, i: number) => {
    yazildi.current = true;
    setSol(measureText(n.sol_cm));
    setOn(measureText(n.on_cm));
    setYuk(measureText(n.yukseklik_cm));
    setNot(noktaAdi(n, i));
    setHata(null);
  };

  const alan = (etiket: string, deger: string, degis: (v: string) => void, id: string, klavye: "decimal-pad" | "default") => (
    <View style={styles.alan}>
      <Text style={styles.etiket}>{etiket}</Text>
      <TextInput
        style={styles.girdi}
        value={deger}
        onChangeText={(v) => {
          yazildi.current = true;
          degis(v);
        }}
        keyboardType={klavye}
        accessibilityLabel={etiket}
        testID={id}
      />
    </View>
  );

  return (
    <View style={styles.form} testID={testID}>
      <Text style={styles.aciklama}>{t("kontrol.kabinSensoru.konum.aciklama")}</Text>
      {hazir.length > 0 ? (
        <View style={styles.hazir} testID="sensor-konumu-hazir">
          <Text style={styles.etiket}>{t("kontrol.kabinSensoru.konum.hazir")}</Text>
          <View style={styles.satir}>
            {hazir.map((n, i) => (
              <TouchableOpacity
                key={`${i}-${n.ad.tr}`}
                style={styles.cip}
                onPress={() => hazirSec(n, i)}
                accessibilityRole="button"
                testID={`sensor-konumu-hazir-${i}`}
              >
                <Text style={styles.cipMetni}>{noktaAdi(n, i)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}
      <View style={styles.satir}>
        {alan(t("kontrol.kabinSensoru.konum.sol"), sol, setSol, "sensor-konumu-sol", "decimal-pad")}
        {alan(t("kontrol.kabinSensoru.konum.on"), on, setOn, "sensor-konumu-on", "decimal-pad")}
        {alan(t("kontrol.kabinSensoru.konum.yukseklik"), yuk, setYuk, "sensor-konumu-yukseklik", "decimal-pad")}
      </View>
      {baslangicTabani !== undefined
        ? alan(t("kontrol.kabinSensoru.konum.baslangic"), saat, setSaat, "sensor-konumu-saat", "default")
        : null}
      {alan(t("kontrol.kabinSensoru.konum.not"), not, setNot, "sensor-konumu-not", "default")}
      {hata ? (
        <Text style={styles.hata} testID="sensor-konumu-hata">
          {hata}
        </Text>
      ) : null}
      <View style={styles.dugmeler}>
        <TouchableOpacity
          style={[styles.dugme, styles.ana]}
          disabled={mesgul}
          onPress={() => gonder(false)}
          accessibilityRole="button"
          testID="sensor-konumu-kaydet"
        >
          <Text style={styles.dugmeMetni}>
            {tasindi ? t("kontrol.kabinSensoru.konum.tasidim") : t("kontrol.kabinSensoru.konum.kaydet")}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.dugme}
          disabled={mesgul}
          onPress={() => gonder(true)}
          accessibilityRole="button"
          testID="sensor-konumu-serbest"
        >
          <Text style={styles.dugmeMetni}>{t("kontrol.kabinSensoru.konum.serbest")}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.dugme} onPress={onVazgec} accessibilityRole="button" testID="sensor-konumu-vazgec">
          <Text style={styles.dugmeMetni}>{t("kontrol.kabinSensoru.konum.vazgec")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: rs(6), paddingTop: rs(6), borderTopWidth: 1, borderTopColor: colors.border },
  aciklama: { color: colors.textMuted, fontSize: rf(11) },
  satir: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  alan: { minWidth: rs(110), flexGrow: 1, gap: rs(2) },
  etiket: { color: colors.textMuted, fontSize: rf(11) },
  girdi: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: rs(8),
    paddingHorizontal: rs(8),
    paddingVertical: rs(6),
    color: colors.text,
    fontSize: rf(13),
  },
  hata: { color: colors.warning, fontSize: rf(12), fontWeight: "700" },
  dugmeler: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  dugme: {
    minHeight: touch.min,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: rs(8),
    paddingHorizontal: rs(10),
  },
  ana: { backgroundColor: colors.primary, borderColor: colors.primary },
  hazir: { gap: rs(4) },
  cip: {
    minHeight: touch.min,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.cyan,
    borderRadius: rs(16),
    paddingHorizontal: rs(10),
  },
  cipMetni: { color: colors.cyan, fontSize: rf(12), fontWeight: "700" },
  dugmeMetni: { color: colors.text, fontSize: rf(12), fontWeight: "700" },
});
