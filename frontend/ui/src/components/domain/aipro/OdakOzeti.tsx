// Author: mertaygn, cglrgrkn
/**
 * ODAK ÖZETİ (istem 45 · Y273 / Y274): AI Pro onay penceresinde faz / duty'yi üreten ODAK planının fizik denetimi.
 * Eski "hedefte · çevrede · oran" satırının (hoca modelinin birimsiz E'si — yanlış) YERİNE:
 *  - seçilen DOZ (hedefte tepe |B|, mT) ± konum payı (hedef 1 cm kayınca doz değişimi), beklenen (zaman domeni, Y280 hizalı), TAVAN
 *    (o konumda duty ≤ %50 ile verilebilen en büyük doz), çevre ortalaması + oran (odak kipleri) ya da düzgünlük (TÜM PETRİ / tüm vücut);
 *  - PETRİDE ZORUNLU 24 kuyu KÜÇÜK HARİTASI: plakanın KAMERADAKİ yönüyle (kuyular karedeki piksel konumlarına yerleşir), seçili kuyu
 *    işaretli, her kuyuda mT + renk ölçeği + "komşu kuyular da alan alır" (renk + sayı birlikte — renk körlüğü);
 *  - DOZ SEÇİCİ (üst sınır = tavan) + petri kipi (TÜM PETRİ / KUYUCUK) → "Yeniden hesapla" yeni öneri ister (mühür yeni öneride).
 *  - ODD B-2 (ODK-B keşfi 18-11): doz / kip / kuyu değişip yeniden hesaplanmadıysa (KİRLİ) harita "önceki plan" olarak soluk, uyarı
 *    görünür ve üst bileşen (`onKirli`) "Onayla ve Başlat"ı PASİF yapar — onaylanan = ekranda görünen. Tavan YALNIZ hesaplandığı kipte
 *    geçerlidir: kip değişince "en çok" sayısı gösterilmez ("Yeniden hesapla'dan sonra"), doğrulama yalnız > 0 (sunucu tavanı denetler).
 *    Yeni öneri gelince (yeni `odak`) yerel seçim onunla eşitlenir.
 *  - IK1 · Y386 (sahip 03-12 "iki kip olsun"): SÜRÜŞ AMACI seçilir — "Odaklı" (varsayılan) | "Hedefte en yüksek alan"; iki amacın hedef /
 *    çevre / oranı yan yana (öneri `kipler`), en yüksek kipte uyarı (çevre de güçlü alır, bobinler daha çok ısınır); amaç değişimi de KİRLİ.
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import i18n from "i18next";

import { colors, radius, rf, rs, spacing, touch, typography } from "@/theme/tokens";

/** ODK11: `bos` = kamerada sıvı görülmeyen kuyu (yeri plakanın görülen kuyularından hesaplandı) — soluk çizilir, hedef olamaz. */
export type OdakKuyu = { etiket: string; px?: number[] | null; mT: number | null; secili?: boolean; bos?: boolean };
export type OdakOzet = {
  kip: string;
  doz_mT: number;
  beklenen_mT?: number;
  tavan_mT?: number;
  cevre_mT?: number | null;
  oran?: number;
  pay_yuzde?: number;
  sapma_yuzde?: number;
  kuyular?: OdakKuyu[];
  /** ODK8: sürüş frekansı (Hz) — mühürde; yoksa eski mühür (100 Hz). */
  frek_hz?: number;
  /** OTB T-2: fizik tavanı (duty ≤ %50, en iyi yön) — `tavan_mT` MODELİN ulaşabildiği (≤ fizik). */
  fizik_tavan_mT?: number;
  /** OTB T-3: öneride fizik düzeltme adımı uygulandı (genlik × istenen / beklenen). */
  duzeltme?: { ilk_beklenen_mT?: number; kat?: number };
  /** OTB T-1: petride kip / kuyu başına ulaşılabilir tavan (sunucu) — seçim değişince "en çok" yeniden hesap beklemeden doğru. */
  tavanlar?: { TUM_PETRI?: number; KUYUCUK?: Record<string, number> };
  /** TY2 (istem 85): sürüş kipi ("cift" | "tek") + doz tanımı ("tepe" | "ac"); tek yönlüde hedefte tepe / değişen alan (mT). Eski mühürde yok. */
  surus?: string;
  doz_tanimi?: string;
  tepe_mT?: number;
  ac_mT?: number;
  /** IK1 · Y386: sürüş amacı ("odakli" varsayılan | "en_yuksek") — yoksa eski mühür (odaklı). */
  amac?: string;
  /** IK1 · Y386: iki amacın özeti yan yana (öbür amaç kendi varsayılan dozuyla). */
  kipler?: Record<string, OdakKipOzeti>;
};

/** IK1 · Y386: bir sürüş amacının özeti (sunucu `oneri.KIP_OZETI_ALANLARI`). */
export type OdakKipOzeti = {
  doz_mT?: number | null;
  beklenen_mT?: number | null;
  tavan_mT?: number | null;
  cevre_mT?: number | null;
  oran?: number | null;
  engel?: string | null;
};

/** IK1 · Y386 (sahip 03-12 "iki kip olsun"): "Odaklı" VARSAYILAN; "Hedefte en yüksek alan" seçilebilir. */
export const AMACLAR = ["odakli", "en_yuksek"] as const;
export type Amac = (typeof AMACLAR)[number];
/** Sunucunun amacı → bilinen amaç (eski mühür / bilinmeyen → odaklı — sunucu da öyle sayar). */
export const amacOku = (a?: string): Amac => (a === "en_yuksek" ? "en_yuksek" : "odakli");
/** En yüksek kipte doz, 2 basamaklı gösterimin yuvarlaması kadar tavanı aşabilir (sunucu tavanın yakınını tam güç sayar). */
const YUVARLAMA_PAYI = 0.005;

/** OTB T-5: penceredeki SEÇİM (kip + kuyu) — üst bileşen başlık / mühür metnini kirliyken buna göre yazar. */
export type OdakSecim = {
  kip: string;
  kuyu: string;
  /** UX-085: dış (altlık) "Yeniden hesapla" düğmesi için penceredeki seçim — `onYenidenHesapla` ile AYNI argümanlar. */
  doz?: number;
  amac?: string;
  kuyuDegisti?: boolean;
  dozGecerli?: boolean;
};

export const PETRI_KIPLERI = ["KUYUCUK", "TUM_PETRI"] as const;
/** ODD K-6: hedef / çevre oranı bunun altındaysa (≈ 1) hedef komşularından ayrılmıyor — "bu dozda odak yok" açıkça söylenir. */
export const ODAK_YOK_ORANI = 1.1;

/** Dile uyan ondalık (TR "1,25", EN "1.25"). */
export function sayi(n: number | null | undefined, basamak = 2): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return n.toFixed(basamak).replace(".", i18n.language === "en" ? "." : ",");
}

/** TY2: onay özetinin sürüş kipi satırı türü — çift yönlü · tek yönlü + doz tepe |B| · tek yönlü + doz değişen alan; eski mühür (`surus`
 *  yok) → null (satır çizilmez). */
export function surusTuru(odak: OdakOzet): "cift" | "tekTepe" | "tekAc" | null {
  if (odak.surus === "cift") return "cift";
  if (odak.surus !== "tek") return null;
  return odak.doz_tanimi === "ac" ? "tekAc" : "tekTepe";
}

/** TY2: tek yönlüde hedefte değişen alanın (AC) tepe alana oranı, yüzde; hesaplanamazsa NaN ("—"). */
export function acPayi(odak: OdakOzet): number {
  return typeof odak.ac_mT === "number" && typeof odak.tepe_mT === "number" && odak.tepe_mT > 0 ? (100 * odak.ac_mT) / odak.tepe_mT : NaN;
}

/** Kullanıcının yazdığı doz ("1,2" / "1.2") → sayı; geçersiz → NaN. */
export function dozCoz(metin: string): number {
  const t = String(metin ?? "").trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

const DUSUK = [37, 99, 235]; // mavi (düşük)
const YUKSEK = [220, 38, 38]; // kırmızı (yüksek)

/** mT → renk "#rrggbb" (düşük mavi → yüksek kırmızı, doğrusal). */
export function kuyuRengi(v: number | null, min: number, maks: number): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return colors.bgAlt;
  const t = maks > min ? Math.min(1, Math.max(0, (v - min) / (maks - min))) : 1;
  return "#" + DUSUK.map((d, i) => Math.round(d + (YUKSEK[i] - d) * t).toString(16).padStart(2, "0")).join("");
}

const SATIR = "ABCD";
const HUCRE = 40;
const KUTU_G = 6 * (HUCRE + 4);
const KUTU_Y = 4 * (HUCRE + 4);

/** Kuyunun haritadaki yeri (0..1): kameradaki piksel konumu (yön korunur); px yoksa etiketten ızgara (A1 sol üst). */
export function kuyuKonumlari(kuyular: OdakKuyu[]): { x: number; y: number }[] {
  const pxVar = kuyular.length > 0 && kuyular.every((k) => Array.isArray(k.px) && k.px.length >= 2 && k.px.every(Number.isFinite));
  if (pxVar) {
    const us = kuyular.map((k) => Number(k.px![0]));
    const vs = kuyular.map((k) => Number(k.px![1]));
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    return kuyular.map((_, i) => ({
      x: u1 > u0 ? (us[i] - u0) / (u1 - u0) : 0.5,
      y: v1 > v0 ? (vs[i] - v0) / (v1 - v0) : 0.5,
    }));
  }
  return kuyular.map((k) => {
    const r = SATIR.indexOf(String(k.etiket).charAt(0).toUpperCase());
    const c = Number(String(k.etiket).slice(1)) - 1;
    return r >= 0 && c >= 0 && c <= 5 ? { x: c / 5, y: r / 3 } : { x: 0.5, y: 0.5 };
  });
}

export function KuyuHaritasi({
  kuyular,
  secilen,
  onSec,
  doz,
  eski = false,
  eskiEtiketi = true,
}: {
  kuyular: OdakKuyu[];
  /** AP-B3: kullanıcının haritada seçtiği kuyu (yoksa mühürdeki `secili`). */
  secilen?: string;
  /** AP-B3: verilirse DOLU kuyular dokunulabilir (boş kuyu hedef OLAMAZ — ODK11); seçim "Yeniden hesapla" ile yeni öneri ister. */
  onSec?: (etiket: string) => void;
  /** ODD B-2: seçim değişti, harita hâlâ ÖNCEKİ planı gösteriyor → soluk + "önceki plan" etiketi. */
  eski?: boolean;
  /** UX-085: onay penceresinde (tek ileti altlıkta) "önceki plan" etiketi çizilmez — harita yine soluk, değerler "—". */
  eskiEtiketi?: boolean;
  /** ODD K-6: haritanın hesaplandığı doz (mT) — başlık "seçilen dozda beklenen" der (tavanla karıştırılıyordu). */
  doz?: number;
}) {
  const { t } = useTranslation();
  const degerler = kuyular.map((k) => k.mT).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const min = degerler.length ? Math.min(...degerler) : 0;
  const maks = degerler.length ? Math.max(...degerler) : 0;
  const yer = kuyuKonumlari(kuyular);
  const bosSayi = kuyular.filter((k) => k.bos).length;
  return (
    <View testID="odak-kuyu-haritasi" accessibilityLabel={t("ai.pro.onay.odak.haritaBaslik")}>
      <Text style={s.haritaBaslik} testID="odak-harita-baslik">
        {typeof doz === "number" ? t("ai.pro.onay.odak.haritaBaslikDoz", { doz: sayi(doz) }) : t("ai.pro.onay.odak.haritaBaslik")}
      </Text>
      {eski && eskiEtiketi ? <Text testID="odak-harita-eski" style={s.uyari}>{t("ai.pro.onay.odak.eskiPlan")}</Text> : null}
      <View style={[s.kutu, { width: rs(KUTU_G), height: rs(KUTU_Y) }, eski && s.eski]}>
        {kuyular.map((k, i) => {
          const isaretli = secilen ? k.etiket === secilen : !!k.secili;
          // OTB T-4: kirliyken erişilebilirlik etiketi de önceki planın sayısını SÖYLEMEZ
          const deger = eski ? "—" : sayi(k.mT);
          const etiket = isaretli
            ? t("ai.pro.onay.odak.kuyuEtiketSecili", { etiket: k.etiket, deger, secili: t("ai.pro.onay.odak.secili") })
            : k.bos
              ? t("ai.pro.onay.odak.kuyuEtiketBos", { etiket: k.etiket, deger })
              : t("ai.pro.onay.odak.kuyuEtiket", { etiket: k.etiket, deger });
          const stil = [
            s.hucre,
            {
              left: yer[i].x * rs(KUTU_G - HUCRE - 4),
              top: yer[i].y * rs(KUTU_Y - HUCRE - 4),
              backgroundColor: kuyuRengi(k.mT, min, maks),
            },
            isaretli && s.hucreSecili,
            k.bos && s.hucreBos,
          ];
          const icerik = (
            <>
              <Text style={s.hucreEtiket}>{k.etiket}</Text>
              {/* OTB T-4: önceki planın sayısı GİZLİ (tezgâhta sahip haritadaki sayıyı doz diye girmişti) */}
              {eski ? null : <Text style={s.hucreDeger}>{sayi(k.mT)}</Text>}
            </>
          );
          // AP-B3: dolu kuyu dokunulabilir; boş kuyu (ODK11) ve harita salt gösterimken (onSec yok) eskisi gibi düz kutu.
          return onSec && !k.bos ? (
            <TouchableOpacity
              key={k.etiket}
              testID={k.secili ? "odak-kuyu-secili" : `odak-kuyu-${k.etiket}`}
              accessibilityLabel={etiket}
              accessibilityRole="button"
              accessibilityHint={t("ai.pro.onay.odak.kuyuSecIpucu")}
              accessibilityState={{ selected: isaretli }}
              onPress={() => onSec(k.etiket)}
              style={[...stil, { minHeight: touch.min, minWidth: touch.min }]}
            >
              {icerik}
            </TouchableOpacity>
          ) : (
            <View key={k.etiket} testID={k.secili ? "odak-kuyu-secili" : `odak-kuyu-${k.etiket}`} accessibilityLabel={etiket} style={stil}>
              {icerik}
            </View>
          );
        })}
      </View>
      <Text style={s.olcek}>{t("ai.pro.onay.odak.olcek", { min: sayi(min), maks: sayi(maks) })}</Text>
      <Text style={s.uyari}>{t("ai.pro.onay.odak.komsuUyari")}</Text>
      {bosSayi > 0 ? (
        <Text testID="odak-bos-kuyu" style={s.olcek}>{t("ai.pro.onay.odak.bosKuyu", { sayi: bosSayi })}</Text>
      ) : null}
    </View>
  );
}

export function OdakOzeti({
  odak, busy, onYenidenHesapla, onKirli, konumEski, onKonumTazele, onSecim, oncekiHedef, disDugme = false, ayrinti,
}: {
  /** UX-037 / UX-086 / UX-117 (istem 136B G5b-3b, B1 İDEAL): araştırma onay penceresi ÖZET kipi — verilirse önce tek sayı "Hedefte ≈ X mT
   *  (istenen Y)" + odak satırı (✓ / ⚠ + eylem) görünür; doz ± konum payı, sürüş amacı, frekans, sürüş kipi, beklenen / tavan, çevre
   *  sayıları, fizik tavanı, düzeltme, kaynak, iki kip karşılaştırması, amaç seçici ve (konum tazeyken) "Konumu tazele" YALNIZ `true`
   *  iken (üstteki "Ayrıntılar ▸"). Verilmezse (tek başına çizim) her şey eskisi gibi görünür. Doz girişi, petri kipi ve kuyu haritası
   *  her iki kipte görünür; konum ESKİYKEN "Konumu tazele" özet kipinde de görünür (onayın tek çaresi — gizlenmez). */
  ayrinti?: boolean;
  odak: OdakOzet;
  busy?: boolean;
  /** Doz / petri kipi / (AP-B3) haritadan seçilen kuyu / (IK1) sürüş amacı değişince yeni öneri iste (yeni mühür). Verilmezse seçici
   *  gösterilmez. */
  onYenidenHesapla?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
  /** ODD B-2: ekrandaki seçim ile önerinin (mühürün) planı ayrıştı mı — üst bileşen onayı buna göre PASİF yapar. */
  onKirli?: (kirli: boolean) => void;
  /** ODD B-3: konum ölçümü 2 dk'ya yaklaştı / geçti — "Konumu tazele ve yeniden hesapla" görünür (yalnız işleyici verildiyse). */
  konumEski?: boolean;
  /** ODD B-3: önizlemeyi kısa açıp taze konumla AYNI doz / kip / kuyuyla yeniden öneri iste (web — sunucu kamerası). */
  onKonumTazele?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
  /** OTB T-5: seçili kip / kuyu (başlık ve mühür metni kirliyken buna göre). */
  onSecim?: (secim: OdakSecim) => void;
  /** OTB T-4: kirliyken "Önceki plan: <hedef>" satırının hedefi (önerinin gösterim adı). */
  oncekiHedef?: string;
  /** UX-085 (istem 136B G5b-3a): onay penceresi "Yeniden hesapla"yı Onayla'nın YANINA (altlığa) koyar — gövdedeki düğme ve kirliyken
   *  çıkan üç ileti ("Önceki plan …", "Seçilen kuyu: … basın", "Değişiklikler henüz uygulanmadı …") burada çizilmez; tek ileti altlıkta. */
  disDugme?: boolean;
}) {
  const { t } = useTranslation();
  const [dozMetni, setDozMetni] = useState(sayi(odak.doz_mT));
  const [kip, setKip] = useState(odak.kip);
  /** AP-B3: mühürdeki kuyu (öneri) ve kullanıcının haritada seçtiği kuyu. */
  const muhurKuyusu = (odak.kuyular || []).find((k) => k.secili)?.etiket || "";
  const [secilenKuyu, setSecilenKuyu] = useState(muhurKuyusu);
  /** IK1 · Y386: planın sürüş amacı (eski mühür → odaklı) ve penceredeki seçim. */
  const planAmaci = amacOku(odak.amac);
  const [amac, setAmac] = useState<Amac>(planAmaci);
  // ODD B-2: yeni öneri (yeni plan) gelince yerel seçim onunla eşitlenir — eski seçim yeni planı "kirli" göstermesin.
  useEffect(() => {
    setDozMetni(sayi(odak.doz_mT));
    setKip(odak.kip);
    setSecilenKuyu((odak.kuyular || []).find((k) => k.secili)?.etiket || "");
    setAmac(amacOku(odak.amac));
  }, [odak]);
  const kuyuDegisti = !!secilenKuyu && secilenKuyu !== muhurKuyusu;
  const secimKuyusu = secilenKuyu || muhurKuyusu;
  /** IK1: kip ve kuyu önerininkiyle aynı (yalnız doz / amaç değişebilir) — iki amacın karşılaştırması ve tavanı bu hedefte geçerli. */
  const ayniHedef = kip === odak.kip && !kuyuDegisti;
  // OTB T-1 / T-2: "en çok" SEÇİLİ kip / kuyunun MODELCE ulaşılabilir tavanı — seçim mühürdeki plansa planınki, değilse önerinin
  // `tavanlar`ı (sunucu, aynı hesap). Bilinmiyorsa sayı söylenmez (ODD B-2: tavan yalnız hesaplandığı seçimde geçerli).
  // IK1: amaç değiştiyse o amacın tavanı (karşılaştırmadan); `tavanlar` ODAKLI tavandır — en yüksek kipte başka hedefe uygulanmaz.
  const tavanSecim = ayniHedef
    ? amac === planAmaci
      ? odak.tavan_mT
      : odak.kipler?.[amac]?.tavan_mT
    : amac !== "odakli"
      ? undefined
      : kip === "TUM_PETRI"
        ? odak.tavanlar?.TUM_PETRI
        : secimKuyusu
          ? odak.tavanlar?.KUYUCUK?.[secimKuyusu]
          : undefined;
  const tavanGecerli = typeof tavanSecim === "number" && Number.isFinite(tavanSecim);
  const tavan = tavanGecerli ? (tavanSecim as number) : NaN;
  const kuyuSecilmeli = kip === "KUYUCUK" && !secimKuyusu;
  const doz = dozCoz(dozMetni);
  const dozUst = amac === "en_yuksek" ? tavan + YUVARLAMA_PAYI : tavan;
  const dozGecerli = Number.isFinite(doz) && doz > 0 && (!Number.isFinite(tavan) || doz <= dozUst);
  // ODD B-2: ekrandaki seçim önerinin planından farklı (ya da doz okunamıyor) → KİRLİ: harita / tablo önceki plan, onay pasif.
  const kirli =
    !(Number.isFinite(doz) && Math.abs(doz - odak.doz_mT) < 0.005) || kip !== odak.kip || kuyuDegisti || amac !== planAmaci;
  /** IK1: amacın gösterim adı (değer kümesi KAPALI — `AMACLAR`; K-3 izin listesinde). */
  const amacAdi = (a: Amac) => t(`ai.pro.onay.odak.amac.${a}`);
  /** IK1: amaç seçilince doz o amacın önerdiği doza geçer (en yüksek kipte tavan = tam güç). */
  const amacSec = (a: Amac) => {
    setAmac(a);
    const oneri = a === planAmaci ? odak.doz_mT : odak.kipler?.[a]?.doz_mT;
    if (typeof oneri === "number" && Number.isFinite(oneri)) setDozMetni(sayi(oneri));
  };
  useEffect(() => {
    onKirli?.(kirli);
  }, [kirli, onKirli]);
  useEffect(() => {
    onSecim?.({ kip, kuyu: secimKuyusu, doz, amac, kuyuDegisti, dozGecerli });
  }, [kip, secimKuyusu, doz, amac, kuyuDegisti, dozGecerli, onSecim]);
  const petri = (PETRI_KIPLERI as readonly string[]).includes(odak.kip);
  const duzgunluk = odak.kip === "TUM_PETRI" || odak.kip === "KEDI_TV";
  const surus = surusTuru(odak);
  /** UX-037: özet kipi (pencere `ayrinti` verdi) · ayrıntı satırları görünür mü (tek başına çizimde HEP). */
  const ozetKipi = ayrinti !== undefined;
  const detay = ayrinti !== false;
  const odakZayif = !duzgunluk && typeof odak.oran === "number" && odak.oran < ODAK_YOK_ORANI;
  /** UX-037: odak zayıfken EYLEM — öbür amaç (hedefte en yüksek alan) bu hedefte hesaplanabildiyse onu denemek tek dokunuş (seçim KİRLİ
   *  olur → altlıkta "Yeniden hesapla"; onay kapısı AYNEN). Satır yalnız KİRLİ DEĞİLKEN çizilir → penceredeki amaç = planın amacı. */
  const enYuksek = odak.kipler?.en_yuksek;
  const enYuksekDenenebilir =
    ozetKipi && odakZayif && !!onYenidenHesapla && ayniHedef && planAmaci === "odakli" &&
    !!enYuksek && !enYuksek.engel && typeof enYuksek.beklenen_mT === "number";

  return (
    <View testID="odak-ozeti" style={s.wrap}>
      {kirli ? (
        disDugme ? null : <Text testID="odak-onceki-plan" style={s.uyari}>{t("ai.pro.onay.odak.oncekiPlan", { hedef: oncekiHedef || "—" })}</Text>
      ) : (
        <>
      {/* UX-086: üç sayı ("Doz", "Beklenen", "Odaklı: hedefte …") yerine TEK sayı — hedefe giden (beklenen) + istenen; öbürleri Ayrıntılar'da. */}
      {ozetKipi ? (
        <Text testID="odak-hedefte" style={s.satirKalin}>
          {typeof odak.beklenen_mT === "number"
            ? t("ai.pro.onay.odak.hedefte", { beklenen: sayi(odak.beklenen_mT), doz: sayi(odak.doz_mT) })
            : t("ai.pro.onay.odak.doz", { doz: sayi(odak.doz_mT), pay: sayi(odak.pay_yuzde, 0) })}
        </Text>
      ) : null}
      {/* UX-037: odak durumu tek satır — zayıfsa NE YAPILACAĞI (fantomda "çevre doku", petride "komşu kuyular"). */}
      {ozetKipi && odakZayif ? (
        <Text testID="odak-odak-yok" style={s.uyari}>
          {petri
            ? t("ai.pro.onay.odak.odakYok", { oran: sayi(odak.oran, 1) })
            : t("ai.pro.onay.odak.odakYokCevre", { oran: sayi(odak.oran, 1) })}
        </Text>
      ) : ozetKipi && !duzgunluk && typeof odak.oran === "number" ? (
        <Text testID="odak-odak-var" style={s.satir}>{t("ai.pro.onay.odak.odakVar", { oran: sayi(odak.oran, 1) })}</Text>
      ) : null}
      {enYuksekDenenebilir ? (
        <TouchableOpacity
          testID="odak-en-yuksek-dene"
          style={[s.baglanti, { minHeight: touch.min }]}
          onPress={() => amacSec("en_yuksek")}
          accessibilityRole="button"
        >
          <Text style={s.baglantiYazi}>{t("ai.pro.onay.odak.enYuksekDene", { hedef: sayi(enYuksek!.beklenen_mT) })}</Text>
        </TouchableOpacity>
      ) : null}
      {detay ? (
        <>
      <Text style={s.satirKalin}>
        {t("ai.pro.onay.odak.doz", { doz: sayi(odak.doz_mT), pay: sayi(odak.pay_yuzde, 0) })}
      </Text>
      <Text testID="odak-amac" style={s.satir}>
        {t("ai.pro.onay.odak.amacSatiri", { amac: amacAdi(planAmaci) })}
      </Text>
      <Text testID="odak-frekans" style={s.satir}>
        {t("ai.pro.onay.odak.frekans", { f: odak.frek_hz ?? 100 })}
      </Text>
      {surus ? (
        <Text testID="odak-surus-kipi" style={s.satir}>
          {surus === "cift"
            ? t("ai.pro.onay.odak.surusCift")
            : surus === "tekAc"
              ? t("ai.pro.onay.odak.surusTekAc", { tepe: sayi(odak.tepe_mT) })
              : t("ai.pro.onay.odak.surusTekTepe", { ac: sayi(odak.ac_mT), pay: sayi(acPayi(odak), 0) })}
        </Text>
      ) : null}
      <Text style={s.satir}>
        {t("ai.pro.onay.odak.beklenen", { beklenen: sayi(odak.beklenen_mT), tavan: sayi(odak.tavan_mT) })}
      </Text>
      {duzgunluk ? (
        <Text style={s.satir}>{t("ai.pro.onay.odak.duzgunluk", { oran: sayi(odak.oran) })}</Text>
      ) : (
        <Text style={s.satir}>{t("ai.pro.onay.odak.cevre", { cevre: sayi(odak.cevre_mT), oran: sayi(odak.oran, 1) })}</Text>
      )}
      {!ozetKipi && odakZayif ? (
        <Text testID="odak-odak-yok" style={s.uyari}>{t("ai.pro.onay.odak.odakYok", { oran: sayi(odak.oran, 1) })}</Text>
      ) : null}
      {typeof odak.fizik_tavan_mT === "number" && typeof odak.tavan_mT === "number" && odak.fizik_tavan_mT > odak.tavan_mT * 1.01 ? (
        <Text testID="odak-fizik-tavan" style={s.kaynak}>
          {t("ai.pro.onay.odak.fizikTavan", { tavan: sayi(odak.tavan_mT), fizik: sayi(odak.fizik_tavan_mT) })}
        </Text>
      ) : null}
      {odak.duzeltme && typeof odak.duzeltme.kat === "number" ? (
        <Text testID="odak-duzeltme" style={s.kaynak}>
          {t("ai.pro.onay.odak.duzeltme", { kat: sayi(odak.duzeltme.kat), ilk: sayi(odak.duzeltme.ilk_beklenen_mT) })}
        </Text>
      ) : null}
        </>
      ) : null}
        </>
      )}
      {detay ? (
      <Text style={s.kaynak}>
        {planAmaci === "en_yuksek" ? t("ai.pro.onay.odak.kaynakEnYuksek") : t("ai.pro.onay.odak.kaynak")}
      </Text>
      ) : null}
      {/* IK1 · Y386: iki amaç yan yana (aynı hedefte; öbür amaç kendi önerilen dozuyla) — kullanıcı seçer. */}
      {detay && odak.kipler && ayniHedef ? (
        <View testID="odak-kipler" style={s.wrap}>
          <Text style={s.satir}>{t("ai.pro.onay.odak.karsilastirmaBaslik")}</Text>
          {AMACLAR.map((a) => {
            const k = odak.kipler?.[a];
            if (!k) return null;
            const ad = amacAdi(a);
            const metin = k.engel
              ? t("ai.pro.onay.odak.karsilastirmaEngel", { amac: ad })
              : duzgunluk
                ? t("ai.pro.onay.odak.karsilastirmaDuzgunluk", { amac: ad, hedef: sayi(k.beklenen_mT), oran: sayi(k.oran) })
                : t("ai.pro.onay.odak.karsilastirmaSatiri", {
                    amac: ad,
                    hedef: sayi(k.beklenen_mT),
                    cevre: sayi(k.cevre_mT),
                    oran: sayi(k.oran, 1),
                  });
            return (
              <Text key={a} testID={`odak-kipler-${a}`} style={a === planAmaci ? s.satirKalin : s.satir}>
                {metin}
              </Text>
            );
          })}
        </View>
      ) : null}
      {amac === "en_yuksek" ? (
        <Text testID="odak-en-yuksek-uyari" style={s.uyari}>{t("ai.pro.onay.odak.enYuksekUyari")}</Text>
      ) : null}

      {Array.isArray(odak.kuyular) && odak.kuyular.length ? (
        <KuyuHaritasi
          kuyular={odak.kuyular}
          doz={odak.doz_mT}
          eski={kirli}
          eskiEtiketi={!disDugme}
          secilen={secilenKuyu || undefined}
          onSec={
            onYenidenHesapla
              ? (e) => {
                  setSecilenKuyu(e);
                  if (kip !== "KUYUCUK") setKip("KUYUCUK"); // tek kuyu hedefi KUYUCUK kipindedir
                }
              : undefined
          }
        />
      ) : null}
      {onYenidenHesapla && Array.isArray(odak.kuyular) && odak.kuyular.length && !(disDugme && kuyuDegisti) ? (
        <Text testID="odak-kuyu-sec-ipucu" style={kuyuDegisti ? s.uyari : s.olcek}>
          {kuyuDegisti ? t("ai.pro.onay.odak.secilenKuyu", { etiket: secilenKuyu }) : t("ai.pro.onay.odak.haritaSecIpucu")}
        </Text>
      ) : null}

      {onYenidenHesapla ? (
        <View style={s.secici}>
          {/* UX-117: amaç seçici özet kipinde Ayrıntılar'da (odak zayıfken "Hedefte en yüksek alanı dene" eylemi yukarıda). */}
          {detay && odak.kipler ? (
            <View style={s.kipSatiri} accessibilityRole="radiogroup" accessibilityLabel={t("ai.pro.onay.odak.amacEtiket")}>
              {AMACLAR.map((a) => (
                <TouchableOpacity
                  key={a}
                  testID={`odak-amac-${a}`}
                  style={[s.kipDugme, amac === a && s.kipDugmeSecili, { minHeight: touch.min }]}
                  onPress={() => amacSec(a)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: amac === a }}
                >
                  <Text style={[s.kipYazi, amac === a && s.kipYaziSecili]}>{amacAdi(a)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          {petri ? (
            <View style={s.kipSatiri} accessibilityRole="radiogroup" accessibilityLabel={t("ai.pro.onay.odak.kipEtiket")}>
              {PETRI_KIPLERI.map((k) => (
                <TouchableOpacity
                  key={k}
                  testID={`odak-kip-${k}`}
                  style={[s.kipDugme, kip === k && s.kipDugmeSecili, { minHeight: touch.min }]}
                  onPress={() => setKip(k)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: kip === k }}
                >
                  <Text style={[s.kipYazi, kip === k && s.kipYaziSecili]}>{t(`ai.pro.onay.odak.kip.${k}`)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <Text testID="odak-doz-etiket" style={s.satir}>
            {tavanGecerli
              ? t("ai.pro.onay.odak.dozSec", { tavan: sayi(tavan) })
              : kuyuSecilmeli
                ? t("ai.pro.onay.odak.dozSecKuyuSec")
                : t("ai.pro.onay.odak.dozSecKipDegisti")}
          </Text>
          <View style={s.dozSatiri}>
            <TextInput
              testID="odak-doz-girdi"
              style={[s.girdi, { minHeight: touch.min }]}
              value={dozMetni}
              onChangeText={setDozMetni}
              keyboardType="decimal-pad"
              accessibilityLabel={
                tavanGecerli
                  ? t("ai.pro.onay.odak.dozSec", { tavan: sayi(tavan) })
                  : kuyuSecilmeli
                    ? t("ai.pro.onay.odak.dozSecKuyuSec")
                    : t("ai.pro.onay.odak.dozSecKipDegisti")
              }
            />
            {disDugme ? null : (
            <TouchableOpacity
              testID="odak-yeniden-hesapla"
              style={[s.dugme, (!dozGecerli || busy) && s.dugmePasif, { minHeight: touch.min }]}
              disabled={!dozGecerli || !!busy}
              onPress={() => onYenidenHesapla(doz, kip, kuyuDegisti ? secilenKuyu : undefined, amac)}
              accessibilityRole="button"
              accessibilityState={{ disabled: !dozGecerli || !!busy }}
            >
              <Text style={s.dugmeYazi}>{t("ai.pro.onay.odak.yenidenHesapla")}</Text>
            </TouchableOpacity>
            )}
          </View>
          {!dozGecerli ? (
            <Text testID="odak-doz-hata" style={s.uyari}>
              {tavanGecerli ? t("ai.pro.onay.odak.dozGecersiz", { tavan: sayi(tavan) }) : t("ai.pro.onay.odak.dozGecersizTavansiz")}
            </Text>
          ) : null}
          {kirli && !disDugme ? (
            <Text testID="odak-kirli" style={s.uyari} accessibilityLiveRegion="polite">{t("ai.pro.onay.odak.kirliUyari")}</Text>
          ) : null}
          {/* KA KP10 (istem 112): "Konumu tazele" ölçüm taze iken de GÖRÜNÜR (kaydırılan numune / hayvan için); eski uyarısı yalnız eskiyken.
              UX-117: özet kipinde taze konumda Ayrıntılar'da (üç yeniden hesap düğmesi Onayla'nın üstünde üst üste duruyordu); ESKİYKEN
              onayın tek çaresi olduğu için gizlenmez. */}
          {onKonumTazele && (detay || konumEski) ? (
            <>
              {konumEski ? <Text testID="odak-konum-eski" style={s.uyari}>{t("ai.pro.onay.odak.konumEskiUyari")}</Text> : null}
              <TouchableOpacity
                testID="odak-konum-tazele"
                style={[s.dugme, s.dugmeGenis, (!dozGecerli || busy) && s.dugmePasif, { minHeight: touch.min }]}
                disabled={!dozGecerli || !!busy}
                onPress={() => onKonumTazele(doz, kip, kuyuDegisti ? secilenKuyu : undefined, amac)}
                accessibilityRole="button"
                accessibilityState={{ disabled: !dozGecerli || !!busy }}
              >
                <Text style={s.dugmeYazi}>{t("ai.pro.onay.odak.konumTazele")}</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: spacing.xs, marginTop: spacing.xs },
  satir: { color: colors.text, fontSize: rf(12), fontWeight: "600" },
  satirKalin: { color: colors.text, fontSize: rf(13), fontWeight: "800" },
  kaynak: { color: colors.textMuted, fontSize: rf(11) },
  uyari: { color: colors.warning, fontSize: rf(11), fontWeight: "700" },
  haritaBaslik: { color: colors.text, fontSize: rf(12), fontWeight: "700", marginTop: spacing.xs },
  kutu: { position: "relative", marginTop: spacing.xs, backgroundColor: colors.bgAlt, borderRadius: radius.md },
  hucre: {
    position: "absolute",
    width: rs(HUCRE),
    height: rs(HUCRE),
    borderRadius: rs(HUCRE / 2),
    alignItems: "center",
    justifyContent: "center",
  },
  hucreSecili: { borderWidth: 3, borderColor: colors.text },
  hucreBos: { opacity: 0.35, borderWidth: 1, borderStyle: "dashed", borderColor: colors.textMuted },
  eski: { opacity: 0.4 },
  // KP-5: punto kapısı (test_arayuz_yazi_olcegi_kapisi) — en küçük okunur punto typography.small (11); 40 px dairede iki satır sığar.
  hucreEtiket: { color: "#FFFFFF", fontSize: typography.small, fontWeight: "800" },
  hucreDeger: { color: "#FFFFFF", fontSize: typography.small, fontWeight: "700" },
  olcek: { color: colors.textMuted, fontSize: rf(11) },
  secici: { gap: spacing.xs, marginTop: spacing.sm },
  kipSatiri: { flexDirection: "row", gap: spacing.xs },
  kipDugme: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  kipDugmeSecili: { backgroundColor: colors.primary, borderColor: colors.primary },
  kipYazi: { color: colors.text, fontSize: rf(12), fontWeight: "700" },
  kipYaziSecili: { color: "#04121F" },
  dozSatiri: { flexDirection: "row", gap: spacing.xs, alignItems: "center" },
  girdi: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    color: colors.text,
    fontSize: rf(13),
  },
  dugme: { backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: spacing.md, justifyContent: "center" },
  dugmePasif: { opacity: 0.5 },
  dugmeGenis: { alignItems: "center", paddingVertical: spacing.xs },
  dugmeYazi: { color: "#04121F", fontSize: rf(12), fontWeight: "800" },
  // UX-037: odak zayıfken eylem bağlantısı (ikincil — Onayla ile yarışmaz)
  baglanti: { justifyContent: "center", alignSelf: "flex-start" },
  baglantiYazi: { color: colors.primary, fontSize: rf(12), fontWeight: "800" },
});
