// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) A3 — Kontrol sekmesi "Alan haritası" kartı: çalışan bobinlerin duty / faz / frekansından sunucunun hesapladığı tepe |B|
 * dağılımının YATAY KESİTİ (üstten bakış, ön aşağıda), saniyede bir.
 * =====================================================================================================================================
 * - Varsayılan KAPALI; açılınca abone olur (`useFieldMap`), kapanınca / ekrandan çıkınca abonelik biter (sunucu hesabı durur).
 * - Katman: taban (plaka yüksekliği, varsayılan) · orta · tavan. Renk ölçeği BÜTÜN hacmin en yükseğine göre (katmanlar karşılaştırılabilir).
 * - Dokunuş / tıklamayla nokta değeri; en yüksek değer + yeri; "Model tahmini, ölçüm değil" etiketi HER ZAMAN görünür.
 * - KK1 g (istem 65, YG2 B11): Y308 sensör konumu girildiyse haritada sensör İŞARETİ (en yakın kesit; "Sensör" kesit düğmesi) + o
 *   noktadaki MODEL değeri + MLX ölçümü + fark % (ölçüm yoksa yalnız model). Konum yoksa eylem metni ("Kabin sensörü › Sensör konumu").
 * - YALNIZ GÖSTERİM: hiçbir sürüş kararı bu karttan alınmaz; ACİL DURDUR ve kontrol akışı bu karttan ETKİLENMEZ (kart sekme içeriğinin
 *   ALTINDA durur, ACİL DURDUR düğmesinin yeri değişmez).
 */
import { useMemo, useState } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Magnet } from "lucide-react-native";
import Svg, { Circle, Rect } from "react-native-svg";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { useLiveData } from "@/context/LiveDataContext";
import { useFieldMap } from "@/hooks/useFieldMap";
import { ondalikMetni } from "@/i18n/lang";
import {
  KATMANLAR,
  farkYuzde,
  haritayiCoz,
  katmanIndeksi,
  kesit,
  kesitEnBuyuk,
  mTBicimle,
  renk,
  sensorYeri,
  type AlanHaritasiVerisi,
  type Katman,
  type KesitHucresi,
  type SensorVerisi,
} from "@/services/fieldMap";
import { alanGosterilebilir } from "@/utils/fieldRead";
import { stmBobiniMi } from "@/services/coilVisibility";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { Toggle } from "@/components/ui/Toggle";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";

/** Kartın bu eninden sonra harita solda, sayılar sağda (tasarım s. 30). */
const TWO_COLUMN_MIN = 560;

function durumMetni(t: TFunction, durum: string): string {
  switch (durum) {
    case "sifir":
      return t("kontrol.alanHaritasi.durum.sifir");
    case "kalibrasyonYok":
      return t("kontrol.alanHaritasi.durum.kalibrasyonYok");
    case "kalibrasyonBozuk":
      return t("kontrol.alanHaritasi.durum.kalibrasyonBozuk");
    case "kalibrasyonEski":
      return t("kontrol.alanHaritasi.durum.kalibrasyonEski");
    case "eslemeDogrulanmadi":
      return t("kontrol.alanHaritasi.durum.eslemeDogrulanmadi");
    case "modelYok":
      return t("kontrol.alanHaritasi.durum.modelYok");
    case "modelBozuk":
      return t("kontrol.alanHaritasi.durum.modelBozuk");
    // TY2b (istem 85 · Y404): tek yönlü sürülen bobin var ama kalibrasyonda tek yönlü eğri yok / bozuk → harita çizilmez, eylem söylenir
    case "tekYonluEgriYok":
      return t("kontrol.alanHaritasi.durum.tekYonluEgriYok");
    case "tekYonluEgriBozuk":
      return t("kontrol.alanHaritasi.durum.tekYonluEgriBozuk");
    default:
      return t("kontrol.alanHaritasi.durum.hata");
  }
}

function katmanEtiketi(t: TFunction, k: Katman): string {
  if (k === "taban") return t("kontrol.alanHaritasi.katman.taban");
  if (k === "orta") return t("kontrol.alanHaritasi.katman.orta");
  return t("kontrol.alanHaritasi.katman.tavan");
}

function uyariMetni(t: TFunction, u: string): string | null {
  if (u === "dutyKirpildi") return t("kontrol.alanHaritasi.uyari.dutyKirpildi");
  if (u === "frekansKalibrasyonDisi") return t("kontrol.alanHaritasi.uyari.frekansKalibrasyonDisi");
  return null;
}

/** Sensör (MLX) son ölçümü: ölçülen alanı bildiren STM bobinlerinin en büyüğü (doğrulanamayan kazanç hariç); yoksa null. */
export function sensorOlcumu(coils: unknown): number | null {
  let m: number | null = null;
  for (const c of Array.isArray(coils) ? coils : []) {
    const k = c as { id?: number; magneticMt?: number; measuredFields?: string[]; alanDogrulanamadi?: boolean };
    if (!stmBobiniMi(Number(k?.id))) continue; // bobin sayısı TEK KAYNAK (D5.42)
    if (k.alanDogrulanamadi || !Array.isArray(k.measuredFields) || !alanGosterilebilir(k, "magneticMt")) continue;
    const v = Number(k.magneticMt);
    if (Number.isFinite(v) && (m === null || v > m)) m = v;
  }
  return m;
}

export function FieldMapCard() {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [acik, setAcik] = useState(false);
  const veri = useFieldMap(acik);
  const { snapshot } = useLiveData();
  const mlx = sensorOlcumu((snapshot as { coils?: unknown } | null)?.coils);
  return (
    <Panel testID="alan-haritasi-karti">
      <View style={s.head}>
        <Magnet color={colors.textSecondary} size={s.headIcon.width} />
        <View style={s.headText}>
          <Text style={s.title}>{t("kontrol.alanHaritasi.baslik")}</Text>
          {acik ? (
            <Text style={s.model} testID="alan-haritasi-model-tahmini">{t("kontrol.alanHaritasi.modelTahmini")}</Text>
          ) : (
            <Text style={s.foot}>{t("kontrol.alanHaritasi.kapali")}</Text>
          )}
        </View>
        <Toggle value={acik} onChange={setAcik} label={t("kontrol.alanHaritasi.acKapat")} testID="alan-haritasi-ac" />
      </View>
      {acik ? (
        <>
          <Govde veri={veri} mlx={mlx} />
          {!veri?.sensor && mlx !== null && (
            <Text style={s.foot} testID="alan-haritasi-mlx">
              {t("kontrol.alanHaritasi.mlx", { deger: mTBicimle(mlx) })}
            </Text>
          )}
          {!veri?.sensor && mlx === null && veri?.durum === "tamam" && (
            <Text style={s.foot} testID="alan-haritasi-sensor-yok">
              {t("kontrol.alanHaritasi.sensor.konumYok")}
            </Text>
          )}
        </>
      ) : null}
    </Panel>
  );
}

/** KK1 g: sensör satırı — konum (cm) + model / ölçüm / fark %; konumu haritaya çevrilemiyorsa eylem söyler. */
function sensorMetni(t: TFunction, s: SensorVerisi, mlx: number | null): string {
  const konum = (s.konumCm ?? []).map((v) => ondalikMetni(v, 1)).join(" / ") || "—";
  if (!s.konumMm) return t("kontrol.alanHaritasi.sensor.yerlesemedi");
  if (s.mT === null || s.mT === undefined) return t("kontrol.alanHaritasi.sensor.tabloDisi", { konum });
  const model = mTBicimle(s.mT);
  if (mlx === null) return t("kontrol.alanHaritasi.sensor.yalnizModel", { konum, model });
  const f = farkYuzde(mlx, s.mT);
  return t("kontrol.alanHaritasi.sensor.karsilastirma", { konum, model, olcum: mTBicimle(mlx), fark: f === null ? "—" : ondalikMetni(f, 1) });
}

function Govde({ veri, mlx }: { veri: AlanHaritasiVerisi | null; mlx: number | null }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  const [width, setWidth] = useState(contentWidth);
  const { scale } = useDesign();
  const [katman, setKatman] = useState<Katman | "sensor">("taban");
  const [secili, setSecili] = useState<{ satir: number; sutun: number } | null>(null);
  const [genislik, setGenislik] = useState(0);
  const harita = useMemo(() => haritayiCoz(veri), [veri]);
  const sKonum = veri?.sensor?.konumMm;
  const yer = useMemo(() => (harita ? sensorYeri(harita, sKonum) : null), [harita, sKonum]);
  const iy = !harita ? 0 : katman === "sensor" ? (yer ? yer.iy : 0) : katmanIndeksi(harita, katman);
  const satirlar = useMemo(() => (harita ? kesit(harita, iy) : []), [harita, iy]);

  if (!veri) return <Text style={s.foot}>{t("kontrol.alanHaritasi.bekleniyor")}</Text>;
  if (!harita) {
    return (
      <Text style={veri.durum === "sifir" ? s.foot : s.warning} testID="alan-haritasi-durum">
        {durumMetni(t, veri.durum === "tamam" ? "hata" : String(veri.durum))}
      </Text>
    );
  }
  const tavan = Math.max(veri.enYuksek?.mT ?? 0, kesitEnBuyuk(satirlar));
  const nx = harita.boyut[0];
  const nz = harita.boyut[2];
  const hucre = genislik > 0 ? genislik / nx : 0;
  const tabanY = Array.isArray(veri.izgara?.camIc) ? -Number(veri.izgara?.camIc?.[1]) / 2 : NaN;
  const kesitY = harita.kok[1] + iy * harita.adim;
  const sec: KesitHucresi | null = secili ? satirlar[secili.satir]?.[secili.sutun] ?? null : null;
  const en = veri.enYuksek;
  const columns = width >= TWO_COLUMN_MIN * scale;
  return (
    <View style={[s.body, columns && s.columns]} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      <View style={[s.map, columns && s.half]}>
        <Text style={s.edge}>{t("kontrol.alanHaritasi.yon.arka")}</Text>
        <View style={s.mapRow}>
          <Text style={s.edge}>{t("kontrol.alanHaritasi.yon.sol")}</Text>
          <View
            style={s.mapBox}
            onLayout={(e: LayoutChangeEvent) => setGenislik(e.nativeEvent.layout.width)}
            testID="alan-haritasi-svg-kutu"
          >
            {hucre > 0 && (
              <Svg width={genislik} height={hucre * nz} testID="alan-haritasi-svg">
                {satirlar.map((satir) =>
                  satir.map((h) => {
                    const isaretli = secili !== null && secili.satir === h.satir && secili.sutun === h.sutun;
                    return (
                      <Rect
                        key={`${h.satir}-${h.sutun}`}
                        x={h.sutun * hucre}
                        y={h.satir * hucre}
                        width={hucre}
                        height={hucre}
                        fill={h.mT === null ? colors.background : renk(tavan > 0 ? h.mT / tavan : 0)}
                        stroke={isaretli ? colors.accent : undefined}
                        strokeWidth={isaretli ? 2 : 0}
                        onPress={() => setSecili({ satir: h.satir, sutun: h.sutun })}
                        testID={`alan-hucre-${h.satir}-${h.sutun}`}
                      />
                    );
                  }),
                )}
                {yer && yer.iy === iy ? (
                  <Circle
                    cx={(yer.sutun + 0.5) * hucre}
                    cy={(yer.satir + 0.5) * hucre}
                    r={Math.max(4, hucre * 0.3)}
                    fill="none"
                    stroke={colors.accent}
                    strokeWidth={3}
                    accessibilityLabel={t("kontrol.alanHaritasi.sensor.isaret")}
                    testID="alan-haritasi-sensor-isaret"
                  />
                ) : null}
              </Svg>
            )}
          </View>
          <Text style={s.edge}>{t("kontrol.alanHaritasi.yon.sag")}</Text>
        </View>
        <Text style={s.edge}>{t("kontrol.alanHaritasi.yon.on")}</Text>
        <View style={s.scale}>
          <Text style={s.foot}>{mTBicimle(0)}</Text>
          <View style={s.scaleBar}>
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((o) => (
              <View key={o} style={[s.scaleStep, { backgroundColor: renk(o) }]} />
            ))}
          </View>
          <Text style={s.foot} testID="alan-haritasi-olcek-ust">
            {t("kontrol.alanHaritasi.olcekUst", { deger: mTBicimle(tavan) })}
          </Text>
        </View>
      </View>
      <View style={[s.values, columns && s.half]}>
        <Tabs
          value={katman}
          onChange={(k) => {
            setKatman(k);
            setSecili(null);
          }}
          items={[...KATMANLAR, ...(yer ? (["sensor"] as const) : [])].map((k) => ({
            key: k,
            label: k === "sensor" ? t("kontrol.alanHaritasi.katman.sensor") : katmanEtiketi(t, k),
            testID: `alan-katman-${k}`,
          }))}
        />
        {en && (
          <Text style={s.value} testID="alan-haritasi-en-yuksek">
            {t("kontrol.alanHaritasi.enYuksek", {
              deger: mTBicimle(en.mT),
              x: Math.round(en.konum[0]),
              y: Math.round(en.konum[1]),
              z: Math.round(en.konum[2]),
            })}
          </Text>
        )}
        <Text style={s.value} testID="alan-haritasi-katman-en-yuksek">
          {t("kontrol.alanHaritasi.katmanEnYuksek", { deger: mTBicimle(kesitEnBuyuk(satirlar)) })}
        </Text>
        {Number.isFinite(tabanY) && (
          <Text style={s.value} testID="alan-haritasi-kesit">
            {t("kontrol.alanHaritasi.kesitYuksekligi", { mm: Math.round(kesitY - tabanY) })}
          </Text>
        )}
        <Text style={sec === null ? s.foot : s.value} testID="alan-haritasi-nokta">
          {sec === null
            ? t("kontrol.alanHaritasi.noktaIpucu")
            : sec.mT === null
              ? t("kontrol.alanHaritasi.noktaYok", { x: Math.round(sec.x), z: Math.round(sec.z) })
              : t("kontrol.alanHaritasi.nokta", { x: Math.round(sec.x), z: Math.round(sec.z), deger: mTBicimle(sec.mT) })}
        </Text>
        {veri.sensor ? (
          <Text style={s.value} testID="alan-haritasi-sensor">
            {sensorMetni(t, veri.sensor, mlx)}
          </Text>
        ) : null}
        {yer && yer.iy !== iy ? (
          <Text style={s.foot} testID="alan-haritasi-sensor-kesit">
            {t("kontrol.alanHaritasi.sensor.baskaKesitte")}
          </Text>
        ) : null}
        {(veri.uyarilar ?? []).map((u) => {
          const m = uyariMetni(t, u);
          return m === null ? null : (
            <Text key={u} style={s.warning} testID={`alan-haritasi-uyari-${u}`}>
              {m}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    head: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    headIcon: { width: d.control.icon + 3 },
    headText: { flex: 1, gap: 2 },
    title: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    model: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
    foot: { color: colors.textSecondary, fontSize: d.type.small },
    warning: { color: colors.warn, fontSize: d.type.small, fontWeight: "600" },
    value: { color: colors.text, fontSize: d.type.body },
    body: { gap: d.space.lg },
    columns: { flexDirection: "row", alignItems: "flex-start" },
    half: { flex: 1, minWidth: 0 },
    map: { gap: d.space.sm },
    mapRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    mapBox: { flex: 1, borderRadius: radius.control, overflow: "hidden" },
    edge: { color: colors.textSecondary, fontSize: d.type.small, textAlign: "center" },
    scale: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    scaleBar: { flex: 1, flexDirection: "row", height: d.space.sm, borderRadius: radius.control, overflow: "hidden" },
    scaleStep: { flex: 1 },
    values: { gap: d.space.md },
  });
