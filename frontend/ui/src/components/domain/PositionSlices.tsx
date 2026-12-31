// Author: mertaygn, cglrgrkn
/**
 * SEANS DETAYI — KABİN SENSÖRÜ KONUM DİLİMLERİ (Y308, sahip 19-11): konum girişi varsa ölçümler konum DİLİMLERİNE ayrılır — dilim
 * başına konum, süre, ortalama / en yüksek mT ve konumlu dilimde aynı noktada aynı sürüşle ODAK alan modelinin TAHMİNİ + fark %;
 * serbest dilimde tahmin YOK (backend `cabin/sensor_konumu.dilimler` — PDF / CSV ile AYNI tablo). Girilmeyi unutulan konum seans
 * bittikten sonra burada girilir / düzeltilir (başlangıç saati seçilerek). Hiç giriş yoksa yalnız "Sensör konumu ekle" düğmesi (kabin
 * sensörü alan ölçtüyse) — ölçüm görünümü bugünküyle BİREBİR. Masaüstü + telefon aynı; ondalık dile göre.
 */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pencil, Plus, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { List } from "@/components/ui/ListRow";
import { Section } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors } from "@/theme/tokens";
import { ondalikMetni } from "@/i18n/lang";
import { runSeconds } from "@/utils/sessionTime";
import { SensorPosForm } from "@/components/domain/SensorPosForm";
import { konumOzeti } from "@/components/domain/CabinSensorCard";
import { gecmisKonumEkle, gecmisKonumSil, type KonumDilimi, type SensorKonumuKaydi } from "@/services/sensorPos";

const saat = (epoch: number) => new Date(epoch * 1000).toTimeString().slice(0, 8);

export function PositionSlices({
  seansId,
  baslangicEpoch,
  konumlar,
  dilimler,
  alanVar,
  onDegisti,
}: {
  seansId: number | string;
  baslangicEpoch: number | null;
  konumlar: SensorKonumuKaydi[];
  dilimler: KonumDilimi[];
  /** Kabin sensörü bu seansta alan ölçtü mü (giriş yokken düğme yalnız o zaman). */
  alanVar: boolean;
  onDegisti: () => void;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [form, setForm] = useState<{ ilk: SensorKonumuKaydi | null } | null>(null);
  if (!konumlar.length && !alanVar) return null;
  const taban = baslangicEpoch ?? konumlar[0]?.zaman_epoch ?? Date.now() / 1000;
  const mT = (v: number | null) => (v === null ? "—" : ondalikMetni(v, 2));

  const kaydet = async (govde: Parameters<typeof gecmisKonumEkle>[1]) => {
    let hata: string | null = null;
    const tamam = await gecmisKonumEkle(seansId, govde, (m) => {
      hata = m;
    });
    if (!tamam) return hata ?? t("kontrol.kabinSensoru.konum.kaydedilemedi");
    // Düzeltme = yeni giriş + eskisinin silinmesi (önce ekle: silme düşerse veri kaybolmaz, çift giriş görünür ve silinebilir).
    if (form?.ilk) await gecmisKonumSil(seansId, form.ilk.id);
    setForm(null);
    onDegisti();
    return null;
  };

  return (
    <Section title={t("seans.detay.konum.baslik")} testID="seans-konum-bolumu">
      {dilimler.length || konumlar.length ? (
        <List>
          {dilimler.map((d, i) => (
            <View key={`${d.baslangic_epoch}-${i}`} style={s.item} testID={`konum-dilimi-${i}`}>
              <Text style={s.main}>
                {`${saat(d.baslangic_epoch)} · ${t("seans.detay.konum.sure", { dk: Math.floor(runSeconds(d.sure_sn) / 60), sn: runSeconds(d.sure_sn) % 60 })} · `}
                {konumOzeti(t, d.serbest ? null : { id: 0, zaman_epoch: d.baslangic_epoch, serbest: false, sol_cm: d.sol_cm, on_cm: d.on_cm, yukseklik_cm: d.yukseklik_cm, not_metni: d.not })}
              </Text>
              <Text style={s.main}>{t("seans.detay.konum.olcum", { ort: mT(d.ortalama_mt), tepe: mT(d.tepe_mt) })}</Text>
              <Text style={s.muted} testID={`konum-dilimi-tahmin-${i}`}>
                {d.tahmin_mt === null
                  ? d.serbest
                    ? t("seans.detay.konum.tahminYokSerbest")
                    : t("seans.detay.konum.tahminYok")
                  : t("seans.detay.konum.tahmin", {
                      tahmin: mT(d.tahmin_mt),
                      fark: d.fark_yuzde === null ? "—" : t("ai.ortak.yuzde", { deger: ondalikMetni(d.fark_yuzde, 1) }),
                    })}
              </Text>
              {d.not ? <Text style={s.muted}>{d.not}</Text> : null}
            </View>
          ))}
          {konumlar.map((k) => (
            <View key={k.id} style={s.entry} testID={`konum-girisi-${k.id}`}>
              <Text style={[s.main, s.entryText]}>{`${saat(k.zaman_epoch)} · ${konumOzeti(t, k)}`}</Text>
              <Button label={t("seans.detay.konum.duzelt")} icon={<Pencil />} variant="ghost" size="sm" onPress={() => setForm({ ilk: k })} testID={`konum-duzelt-${k.id}`} />
              <Button
                label={t("seans.detay.konum.sil")}
                icon={<Trash2 />}
                variant="ghost"
                size="sm"
                onPress={async () => {
                  if (await gecmisKonumSil(seansId, k.id)) onDegisti();
                }}
                testID={`konum-sil-${k.id}`}
              />
            </View>
          ))}
        </List>
      ) : null}
      {form ? (
        <SensorPosForm ilk={form.ilk} baslangicTabani={taban} onVazgec={() => setForm(null)} onKaydet={kaydet} testID="seans-konum-formu" />
      ) : (
        <View style={s.add}>
          <Button label={t("seans.detay.konum.ekle")} icon={<Plus />} variant="secondary" onPress={() => setForm({ ilk: null })} testID="seans-konum-ekle" />
        </View>
      )}
    </Section>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    item: { gap: 2, paddingVertical: d.space.md },
    main: { color: colors.text, fontSize: d.type.body },
    muted: { color: colors.textSecondary, fontSize: d.type.small },
    entry: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: d.space.sm, paddingVertical: d.space.xs },
    entryText: fillWrapRow(220),
    add: { alignItems: "flex-start" },
  });
