// Author: mertaygn, cglrgrkn
/**
 * KABİN SENSÖRÜ (MLX) KARTI — Y306 (sahip 19-11, madde 6): tek MLX alan sensörü kabinde GEZDİRİLİYOR; değer bir bobinin değil KABİNİN
 * sensörüdür. Ana Ekran, Kontrol ve Sensörler'de AYNI bileşen, bobin kartlarından AYRI. Değer yalnız kanal gerçekten ÖLÇÜYORSA
 * (`measuredFields`, Y6 / D1.67) ve kazanç ayarı doğrulandıysa (TD2) gösterilir; yoksa "—" (0 UYDURULMAZ). Masaüstü + telefon aynı.
 * Y308 (madde 7): seans SÜRERKEN "Sensör konumu" — İSTEĞE BAĞLI konum girişi (konumlu / serbest, zaman damgalı; sensör taşındıkça
 * yeni giriş). Hiç giriş yapılmazsa hiçbir şey değişmez. Hiçbir sürüş / ACİL DURDUR koşulu buradan geçmez — yalnız gösterim + kayıt.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Gauge, MapPin } from "lucide-react-native";
import { useLiveData } from "@/context/LiveDataContext";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { ondalikMetni } from "@/i18n/dil";
import { measureText } from "@/utils/measureText";
import { alanGosterilebilir } from "@/utils/olculenAlan";
import { KABIN_SENSORU_KANALI } from "@/utils/kabinSensoru";
import { canliKonum, canliKonumEkle, type HazirNokta, type SensorKonumuKaydi } from "@/services/sensorKonumu";
import { SensorKonumuFormu } from "@/components/domain/SensorKonumuFormu";
import type { CoilStatus } from "@/types/domain";

/** Kabin sensörü kanalının canlı alanı (mT) — ölçülmüyorsa / doğrulanamadıysa null. */
export function kabinSensoruAlani(coils: CoilStatus[] | null | undefined): number | null {
  const k = (coils ?? []).find((c) => Number(c?.id) === KABIN_SENSORU_KANALI);
  if (!k || (k as { alanDogrulanamadi?: boolean }).alanDogrulanamadi) return null;
  if (!alanGosterilebilir(k, "magneticMt")) return null;
  const v = Number((k as { magneticMt?: unknown }).magneticMt);
  return Number.isFinite(v) ? v : null;
}

/** Konum girişinin kısa metni (dile göre ondalık). */
export function konumOzeti(t: TFunction, k: SensorKonumuKaydi | null): string {
  if (!k || k.serbest || k.sol_cm === null || k.on_cm === null || k.yukseklik_cm === null) {
    return t("kontrol.kabinSensoru.konum.serbestDurum");
  }
  // YS2 d (B7, YG0 25-11): en çok 2 ondalık, sondaki sıfırlar atılır (0,75 → "0,75"; eskiden "0,8") — PDF / CSV ile AYNI
  // (`cabin/sensor_konumu.cm_metni`).
  return t("kontrol.kabinSensoru.konum.simdiki", { sol: measureText(k.sol_cm), on: measureText(k.on_cm), yukseklik: measureText(k.yukseklik_cm) });
}

export function KabinSensoruKarti({ testID = "kabin-sensoru-karti" }: { testID?: string }) {
  const { t } = useTranslation();
  const d = useDesign();
  const styles = useDesignStyles(createStyles);
  const { snapshot } = useLiveData();
  const k = (snapshot?.coils ?? []).find((c) => Number(c?.id) === KABIN_SENSORU_KANALI);
  const deger = kabinSensoruAlani(snapshot?.coils);
  const dogrulanamadi = Boolean((k as { alanDogrulanamadi?: boolean } | undefined)?.alanDogrulanamadi);
  // Y308: konum girişi yalnız seans sürerken (kayıt seansa bağlı); seans yoksa düğme çizilmez.
  const seansVar = (snapshot as { activeTreatment?: { isActive?: boolean } } | null)?.activeTreatment?.isActive === true;
  const [konum, setKonum] = useState<SensorKonumuKaydi | null>(null);
  const [formAcik, setFormAcik] = useState(false);
  // FK K1 d2: tezgâh MLX planının hazır noktaları (veri kökü) — formda tek dokunuşla konum.
  const [hazir, setHazir] = useState<HazirNokta[]>([]);

  const yenile = useCallback(async () => {
    const r = await canliKonum();
    setKonum(r?.aktif ? r.konum : null);
    setHazir(Array.isArray(r?.hazir) ? r.hazir : []);
  }, []);

  useEffect(() => {
    if (!seansVar) {
      setKonum(null);
      setFormAcik(false);
      return;
    }
    yenile();
  }, [seansVar, yenile]);

  // BG5: önceki konum kutulara gelir (yalnız biri değiştiyse ötekiler yeniden yazılmaz); notu gelmez, o konuma aitti.
  const onceki = useMemo(() => (konum && !konum.serbest ? { ...konum, not_metni: "" } : null), [konum]);

  return (
    <Panel testID={testID}>
      <View style={styles.satir} accessibilityLabel={t("kontrol.kabinSensoru.baslik")}>
        <Gauge color={colors.textSecondary} size={d.control.icon + 3} />
        <View style={styles.metin}>
          <Text style={styles.baslik}>{t("kontrol.kabinSensoru.baslik")}</Text>
          {/* Değer + konum tek satırda; ölçüm yoksa "Ölçüm yok" (0 uydurulmaz). */}
          <Text style={styles.alt}>
            <Text style={deger === null ? styles.alt : styles.deger} testID="kabin-sensoru-deger">
              {deger === null ? t("kontrol.kabinSensoru.olcumYok") : `${ondalikMetni(deger, 2)} mT`}
            </Text>
            {seansVar ? " · " : null}
            {seansVar ? <Text style={styles.alt} testID="kabin-sensoru-konum">{konumOzeti(t, konum)}</Text> : null}
          </Text>
          {deger === null ? null : <Text style={styles.alt}>{t("kontrol.kabinSensoru.aciklama")}</Text>}
          {dogrulanamadi ? <Text style={styles.uyari}>{t("kontrol.bobin.sensorDogrulanamadi")}</Text> : null}
        </View>
        {seansVar && !formAcik ? (
          <Button
            variant="secondary"
            icon={<MapPin />}
            label={t("kontrol.kabinSensoru.konum.dugme")}
            accessibilityLabel={t("kontrol.kabinSensoru.konum.dugme")}
            onPress={() => setFormAcik(true)}
            testID="kabin-sensoru-konum-dugmesi"
          />
        ) : null}
      </View>
      {seansVar && formAcik ? (
        <SensorKonumuFormu
          hazir={hazir}
          ilk={onceki}
          tasindi={konum !== null}
          onVazgec={() => setFormAcik(false)}
          onKaydet={async (govde) => {
            let hata: string | null = null;
            const tamam = await canliKonumEkle(govde, (m) => {
              hata = m;
            });
            if (!tamam) return hata ?? t("kontrol.kabinSensoru.konum.kaydedilemedi");
            setFormAcik(false);
            await yenile();
            return null;
          }}
        />
      ) : null}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    satir: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    metin: { flex: 1, minWidth: 160, gap: 2 },
    baslik: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    alt: { color: colors.textSecondary, fontSize: d.type.small },
    deger: { color: colors.text, fontSize: d.type.small, fontWeight: "700", fontVariant: ["tabular-nums"] },
    uyari: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
  });
