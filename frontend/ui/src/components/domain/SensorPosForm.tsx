// Author: mertaygn, cglrgrkn
/**
 * SENSÖR KONUMU FORMU — Y308 (sahip 19-11): kabin sensörünün (MLX) konumu İSTEĞE BAĞLI. Sol çıkıntıdan cm + ön çıkıntıdan cm + tabandan
 * yükseklik cm + isteğe bağlı not → "Kaydet" (konumlu) ya da "Serbest (konumsuz)". Seans sonrası kullanımda başlangıç saati de seçilir.
 * Ölçü kuralı Doğrula'nınkiyle AYNI (çıkıntı kenarından). Modal DEĞİL (satır içi) — masaüstü + telefon aynı; ACİL DURDUR'u örtmez.
 * TR klavyede ondalık virgül kabul edilir ("2,5").
 * BG5: önceki konum kutulara dolu gelir; boş ya da sayı olmayan kutu sıfır sayılmaz, adıyla söylenir ve kaydedilmez.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { TextField } from "@/components/ui/TextField";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { inResearchProfile } from "@/services/activeProfile";
import { measureText } from "@/utils/measureText";
import type { HazirNokta, SensorKonumuGovde, SensorKonumuKaydi } from "@/services/sensorPos";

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

export function SensorPosForm({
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
  const styles = useDesignStyles(createStyles);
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
  /** Planda aynı adlı iki nokta olabilir ("Kedi orta · Tüm Vücut"): düğmeleri yerleri ayırır (2.4.5 #7). */
  const pointLabel = (n: HazirNokta, i: number): string => {
    const name = noktaAdi(n, i);
    if (hazir.filter((other, j) => noktaAdi(other, j) === name).length < 2) return name;
    return `${name} · ${t("kontrol.kabinSensoru.konum.simdikiKisa", { sol: measureText(n.sol_cm), on: measureText(n.on_cm), yukseklik: measureText(n.yukseklik_cm) })}`;
  };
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
      <TextField
        label={etiket}
        value={deger}
        onChangeText={(v) => {
          yazildi.current = true;
          degis(v);
        }}
        keyboardType={klavye}
        testID={id}
      />
    </View>
  );
  const kaydet = tasindi ? t("kontrol.kabinSensoru.konum.tasidim") : t("kontrol.kabinSensoru.konum.kaydet");

  return (
    <View style={styles.form} testID={testID}>
      <Text style={styles.aciklama}>{t("kontrol.kabinSensoru.konum.aciklama")}</Text>
      {hazir.length > 0 ? (
        <View style={styles.hazir} testID="sensor-konumu-hazir">
          <Text style={styles.aciklama}>{t("kontrol.kabinSensoru.konum.hazir")}</Text>
          <ChipRow>
            {hazir.map((n, i) => (
              <Chip key={`${i}-${n.ad.tr}`} label={pointLabel(n, i)} onPress={() => hazirSec(n, i)} testID={`sensor-konumu-hazir-${i}`} />
            ))}
          </ChipRow>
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
        <Text style={styles.hata} accessibilityRole="alert" testID="sensor-konumu-hata">
          {hata}
        </Text>
      ) : null}
      <View style={styles.satir}>
        <Button size="sm" label={kaydet} accessibilityLabel={kaydet} disabled={mesgul} onPress={() => gonder(false)} testID="sensor-konumu-kaydet" />
        <Button
          variant="secondary"
          label={t("kontrol.kabinSensoru.konum.serbest")}
          accessibilityLabel={t("kontrol.kabinSensoru.konum.serbest")}
          disabled={mesgul}
          onPress={() => gonder(true)}
          testID="sensor-konumu-serbest"
        />
        <Button
          variant="ghost"
          label={t("kontrol.kabinSensoru.konum.vazgec")}
          accessibilityLabel={t("kontrol.kabinSensoru.konum.vazgec")}
          onPress={onVazgec}
          testID="sensor-konumu-vazgec"
        />
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    form: { gap: d.space.md, paddingTop: d.space.md, borderTopWidth: 1, borderTopColor: colors.line },
    aciklama: { color: colors.textSecondary, fontSize: d.type.small },
    satir: { flexDirection: "row", flexWrap: "wrap", gap: d.space.md },
    alan: { minWidth: d.space.xxl * 4, flexGrow: 1 },
    hazir: { gap: d.space.sm },
    hata: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
  });
