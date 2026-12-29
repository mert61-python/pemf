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
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { ChevronRight, Crosshair, RefreshCw } from "lucide-react-native";

import { Segmented } from "@/components/ai/OptionControls";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { TextField } from "@/components/ui/TextField";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, touch } from "@/theme/tokens";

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

const DUSUK = rgb(colors.dataDeep);
const YUKSEK = rgb(colors.dataPale);

function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
const hex = (c: number[]): string => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
/** Renk ölçeğinin basamakları: tek ton, koyu düşük → açık yüksek. 13 basamağın her birinde kuyunun yazısı ≥ 4,5:1 okunur (`kuyuYaziRengi`). */
const OLCEK = Array.from({ length: 13 }, (_, i) => hex(DUSUK.map((v, k) => v + ((YUKSEK[k] - v) * i) / 12)));

/** mT → ölçekteki renk. Renk körlüğünde de sıra açıklıktan okunur, sayı her kuyuda yazar. */
export function kuyuRengi(v: number | null, min: number, maks: number): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return colors.surfaceAlt;
  const t = maks > min ? Math.min(1, Math.max(0, (v - min) / (maks - min))) : 1;
  return OLCEK[Math.round(t * (OLCEK.length - 1))];
}

/** Kuyunun yazısı: zeminin üstünde kontrastı yüksek olan (açık ya da koyu). */
export function kuyuYaziRengi(zemin: string): string {
  const [r, g, b] = rgb(zemin).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.175 ? colors.media : colors.text;
}

const SATIR = "ABCD";
/** Haritanın en büyük boyu; dar pencerede eni kadar küçülür, kuyu dokunma hedefinin altına inmez. */
const HARITA_G = 324;
const ARA = 6;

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
  komsuUyarisi = true,
}: {
  kuyular: OdakKuyu[];
  /** AP-B3: kullanıcının haritada seçtiği kuyu (yoksa mühürdeki `secili`). */
  secilen?: string;
  /** AP-B3: verilirse DOLU kuyular dokunulabilir (boş kuyu hedef OLAMAZ — ODK11); seçim "Yeniden hesapla" ile yeni öneri ister. */
  onSec?: (etiket: string) => void;
  /** ODD B-2: seçim değişti, harita hâlâ ÖNCEKİ planı gösteriyor → soluk, değerler "—" (ileti pencerenin altlığında, UX-085). */
  eski?: boolean;
  /** ODD K-6: haritanın hesaplandığı doz (mT) — açıklama "seçilen dozda beklenen" der (tavanla karıştırılıyordu). */
  doz?: number;
  /** "Komşu kuyular da alan alır": odak uyarısı bunu zaten söylüyorsa çizilmez. */
  komsuUyarisi?: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const [en, setEn] = useState(HARITA_G);
  const degerler = kuyular.map((k) => k.mT).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const min = degerler.length ? Math.min(...degerler) : 0;
  const maks = degerler.length ? Math.max(...degerler) : 0;
  const yer = kuyuKonumlari(kuyular);
  const bosSayi = kuyular.filter((k) => k.bos).length;
  const cap = Math.max(touch.min, Math.min(en, HARITA_G) / 6 - ARA);
  const boy = 4 * (cap + ARA) - ARA;
  return (
    <View
      style={s.map} testID="odak-kuyu-haritasi" accessibilityLabel={t("ai.pro.onay.odak.haritaBaslik")}
      onLayout={(e) => setEn(Math.round(e.nativeEvent.layout.width))}
    >
      <View style={[s.plate, { height: boy }, eski && s.stale]}>
        {kuyular.map((k, i) => {
          const isaretli = secilen ? k.etiket === secilen : !!k.secili;
          // OTB T-4: kirliyken erişilebilirlik etiketi de önceki planın sayısını SÖYLEMEZ
          const deger = eski ? "—" : sayi(k.mT);
          const etiket = isaretli
            ? t("ai.pro.onay.odak.kuyuEtiketSecili", { etiket: k.etiket, deger, secili: t("ai.pro.onay.odak.secili") })
            : k.bos
              ? t("ai.pro.onay.odak.kuyuEtiketBos", { etiket: k.etiket, deger })
              : t("ai.pro.onay.odak.kuyuEtiket", { etiket: k.etiket, deger });
          const zemin = kuyuRengi(k.mT, min, maks);
          const yazi = { color: k.bos ? colors.textSecondary : kuyuYaziRengi(zemin) };
          const stil = [
            s.well,
            {
              left: yer[i].x * (Math.min(en, HARITA_G) - cap),
              top: yer[i].y * (boy - cap),
              width: cap,
              height: cap,
              borderRadius: cap / 2,
              backgroundColor: zemin,
            },
            k.bos && s.wellEmpty,
            isaretli && s.wellSelected,
          ];
          const icerik = (
            <>
              <Text style={[s.wellName, yazi]} maxFontSizeMultiplier={1.1}>{k.etiket}</Text>
              {/* OTB T-4: önceki planın sayısı GİZLİ (tezgâhta sahip haritadaki sayıyı doz diye girmişti) */}
              {eski ? null : <Text style={[s.wellValue, yazi]} maxFontSizeMultiplier={1.1}>{sayi(k.mT)}</Text>}
            </>
          );
          // AP-B3: dolu kuyu dokunulabilir; boş kuyu (ODK11) ve harita salt gösterimken (onSec yok) eskisi gibi düz kutu.
          return onSec && !k.bos ? (
            <Pressable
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
            </Pressable>
          ) : (
            <View key={k.etiket} testID={k.secili ? "odak-kuyu-secili" : `odak-kuyu-${k.etiket}`} accessibilityLabel={etiket} style={stil}>
              {icerik}
            </View>
          );
        })}
      </View>
      <View style={s.scale} accessible accessibilityLabel={t("ai.pro.onay.odak.olcek", { min: sayi(min), maks: sayi(maks) })} testID="odak-olcek">
        <Text style={s.note}>{sayi(min)}</Text>
        <View style={s.ramp}>
          {OLCEK.map((renk) => <View key={renk} style={[s.rampStep, { backgroundColor: renk }]} />)}
        </View>
        <Text style={s.note}>{t("ai.pro.onay.odak.mT", { deger: sayi(maks) })}</Text>
      </View>
      <Text style={s.note} testID="odak-harita-baslik">
        {typeof doz === "number" ? t("ai.pro.onay.odak.haritaBaslikDoz", { doz: sayi(doz) }) : t("ai.pro.onay.odak.haritaBaslik")}
      </Text>
      {bosSayi > 0 ? (
        <Text testID="odak-bos-kuyu" style={s.note}>{t("ai.pro.onay.odak.bosKuyu", { sayi: bosSayi })}</Text>
      ) : null}
      {komsuUyarisi ? <Text style={[s.note, s.warn]} testID="odak-komsu-uyari">{t("ai.pro.onay.odak.komsuUyari")}</Text> : null}
    </View>
  );
}

/** Öneri penceresinin ayrıntı satırları: geniş pencerede iki sütun, dar pencerede alt alta. */
export function DetailColumns({ left, right, beside }: { left: ReactNode; right: ReactNode; beside: boolean }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={beside ? s.columns : null}>
      <View style={beside ? s.column : null}>{left}</View>
      <View style={beside ? s.column : null}>{right}</View>
    </View>
  );
}

/** Tek ayrıntı satırı: ad solda, değer sağda, altı çizgili. */
export function DetailRow({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.detailRow}>
      <ValueRow label={label} value={value} testID={testID} />
    </View>
  );
}

export function FocusSummary({
  odak, busy, onYenidenHesapla, onKirli, konumEski, onKonumTazele, onSecim, ayrinti, beside = false, detailToggle, leftRows, rightRows,
}: {
  /** UX-037 / UX-086 / UX-117 (istem 136B G5b-3b, B1 İDEAL): araştırma onay penceresi ÖZET kipi — verilirse önce hedefte beklenen alan ve
   *  odak durumu görünür; doz ± konum payı, sürüş amacı, frekans, sürüş kipi, tavan, çevre sayıları, fizik tavanı, düzeltme, kaynak, iki kip
   *  karşılaştırması, amaç seçici ve (konum tazeyken) "Konumu tazele" YALNIZ `true` iken ("Ayrıntılar"). Verilmezse (tek başına çizim,
   *  kedi) her şey görünür. Doz girişi, petri kipi ve kuyu haritası her iki kipte görünür; konum ESKİYKEN "Konumu tazele" özet kipinde de
   *  görünür (onayın tek çaresi — gizlenmez). */
  ayrinti?: boolean;
  odak: OdakOzet;
  busy?: boolean;
  /** Doz / petri kipi / (AP-B3) haritadan seçilen kuyu / (IK1) sürüş amacı değişince yeni öneri istenebilir mi — verilmezse seçici
   *  gösterilmez. Dar pencerede "Yeniden hesapla" onay penceresinin altlığındadır (UX-085); seçim oraya `onSecim` ile gider. */
  onYenidenHesapla?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
  /** ODD B-2: ekrandaki seçim ile önerinin (mühürün) planı ayrıştı mı — üst bileşen onayı buna göre PASİF yapar. */
  onKirli?: (kirli: boolean) => void;
  /** ODD B-3: konum ölçümü 2 dk'ya yaklaştı / geçti — "Konumu tazele ve yeniden hesapla" görünür (yalnız işleyici verildiyse). */
  konumEski?: boolean;
  /** ODD B-3: önizlemeyi kısa açıp taze konumla AYNI doz / kip / kuyuyla yeniden öneri iste (web — sunucu kamerası). */
  onKonumTazele?: (doz: number, kip: string, kuyu?: string, amac?: string) => void;
  /** OTB T-5: seçili kip / kuyu (başlık ve mühür metni kirliyken buna göre). */
  onSecim?: (secim: OdakSecim) => void;
  /** Geniş pencere: harita solda, beklenen alan ve doz sağda; "Yeniden hesapla" doz kutusunun yanında. */
  beside?: boolean;
  /** Uyarılar ile ayrıntı satırları arasına çizilir (pencerenin "Ayrıntılar" düğmesi). */
  detailToggle?: ReactNode;
  /** Pencerenin ayrıntı sütunlarına eklediği satırlar (konum, güven · bobin tablosu). */
  leftRows?: ReactNode;
  rightRows?: ReactNode;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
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
   *  olur → "Yeniden hesapla"; onay kapısı AYNEN). Satır yalnız KİRLİ DEĞİLKEN çizilir → penceredeki amaç = planın amacı. */
  const enYuksek = odak.kipler?.en_yuksek;
  const enYuksekDenenebilir =
    ozetKipi && !kirli && odakZayif && !!onYenidenHesapla && ayniHedef && planAmaci === "odakli" &&
    !!enYuksek && !enYuksek.engel && typeof enYuksek.beklenen_mT === "number";
  const kuyuVar = Array.isArray(odak.kuyular) && odak.kuyular.length > 0;
  const odakUyarisi = !kirli && odakZayif;
  const dozEtiketi = tavanGecerli
    ? t("ai.pro.onay.odak.dozSec", { tavan: sayi(tavan) })
    : kuyuSecilmeli
      ? t("ai.pro.onay.odak.dozSecKuyuSec")
      : t("ai.pro.onay.odak.dozSecKipDegisti");

  const harita = kuyuVar ? (
    <View style={beside ? s.mapColumn : null}>
      <KuyuHaritasi
        kuyular={odak.kuyular!}
        doz={odak.doz_mT}
        eski={kirli}
        komsuUyarisi={!(odakUyarisi && petri)}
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
      {onYenidenHesapla && !kuyuDegisti ? <Text testID="odak-kuyu-sec-ipucu" style={s.note}>{t("ai.pro.onay.odak.haritaSecIpucu")}</Text> : null}
    </View>
  ) : null;

  const secici = (
    <View style={[s.group, beside && kuyuVar && s.doseColumn]}>
      {/* UX-086: üç sayı ("Doz", "Beklenen", "Odaklı: hedefte …") yerine TEK sayı — hedefe giden (beklenen) + istenen; öbürleri Ayrıntılar'da. */}
      {ozetKipi && !kirli ? (
        typeof odak.beklenen_mT === "number" ? (
          <View accessible accessibilityLabel={t("ai.pro.onay.odak.hedefte", { beklenen: sayi(odak.beklenen_mT), doz: sayi(odak.doz_mT) })} testID="odak-hedefte">
            <Text style={s.note}>{t("ai.pro.onay.odak.hedefBeklenen")}</Text>
            <Text style={s.figure}>
              {`≈ ${sayi(odak.beklenen_mT)}`}
              <Text style={s.figureUnit}> mT</Text>
            </Text>
            <Text style={s.requested}>
              {typeof odak.tavan_mT === "number"
                ? t("ai.pro.onay.odak.istenenTavan", { doz: sayi(odak.doz_mT), tavan: sayi(odak.tavan_mT) })
                : t("ai.pro.onay.odak.istenen", { doz: sayi(odak.doz_mT) })}
            </Text>
          </View>
        ) : (
          <Text testID="odak-hedefte" style={s.strong}>{t("ai.pro.onay.odak.doz", { doz: sayi(odak.doz_mT), pay: sayi(odak.pay_yuzde, 0) })}</Text>
        )
      ) : null}
      {onYenidenHesapla ? (
        <>
          {petri ? (
            <Segmented
              items={PETRI_KIPLERI.map((k) => ({ key: k as string, label: t(`ai.pro.onay.odak.kip.${k}`), testID: `odak-kip-${k}` }))}
              value={kip} onChange={setKip} accessibilityLabel={t("ai.pro.onay.odak.kipEtiket")} block
            />
          ) : null}
          {/* UX-117: amaç seçici özet kipinde Ayrıntılar'da (odak zayıfken "Hedefte en yüksek alanı dene" eylemi aşağıda). */}
          {detay && odak.kipler ? (
            <Segmented
              items={AMACLAR.map((a) => ({ key: a, label: amacAdi(a), testID: `odak-amac-${a}` }))}
              value={amac} onChange={amacSec} accessibilityLabel={t("ai.pro.onay.odak.amacEtiket")} block
            />
          ) : null}
          <View style={s.doseRow}>
            <View style={s.dose}>
              <TextField
                label={dozEtiketi} accessibilityLabel={dozEtiketi} unit="mT" value={dozMetni} onChangeText={setDozMetni} keyboardType="decimal-pad"
                error={dozGecerli ? undefined : tavanGecerli ? t("ai.pro.onay.odak.dozGecersiz", { tavan: sayi(tavan) }) : t("ai.pro.onay.odak.dozGecersizTavansiz")}
                testID="odak-doz-girdi" partIDs={{ label: "odak-doz-etiket", error: "odak-doz-hata" }}
              />
            </View>
            {beside ? (
              <Button
                variant="secondary" size="lg" icon={<RefreshCw />} label={t("ai.pro.onay.odak.yenidenHesapla")} disabled={!kirli || !dozGecerli || busy}
                onPress={() => onYenidenHesapla(doz, kip, kuyuDegisti ? secilenKuyu : undefined, amac)} testID="odak-yeniden-hesapla"
              />
            ) : null}
          </View>
        </>
      ) : null}
      {enYuksekDenenebilir ? (
        <View style={s.start}>
          <Button
            variant="link" icon={<ChevronRight />} label={t("ai.pro.onay.odak.enYuksekDene", { hedef: sayi(enYuksek!.beklenen_mT) })}
            onPress={() => amacSec("en_yuksek")} testID="odak-en-yuksek-dene"
          />
        </View>
      ) : null}
      {ozetKipi && !kirli && !odakZayif && !duzgunluk && typeof odak.oran === "number" ? (
        <Text testID="odak-odak-var" style={s.good}>{t("ai.pro.onay.odak.odakVar", { oran: sayi(odak.oran, 1) })}</Text>
      ) : null}
    </View>
  );

  const tazeleDugmesi = onYenidenHesapla && onKonumTazele && (detay || konumEski) ? (
    <Button
      variant="secondary" icon={<Crosshair />} label={t("ai.pro.onay.odak.konumTazele")} disabled={!dozGecerli || busy}
      onPress={() => onKonumTazele(doz, kip, kuyuDegisti ? secilenKuyu : undefined, amac)} testID="odak-konum-tazele"
    />
  ) : null;

  return (
    <View testID="odak-ozeti" style={s.wrap}>
      <View style={beside && kuyuVar ? s.columns : s.group}>
        {harita}
        {secici}
      </View>
      {/* UX-037: odak zayıfsa NE OLDUĞU tek uyarıda (fantomda "çevre doku", petride "komşu kuyular"). */}
      {odakUyarisi ? (
        <Notice
          tone="warn" testID="odak-odak-yok"
          text={petri || !ozetKipi ? t("ai.pro.onay.odak.odakYok", { oran: sayi(odak.oran, 1) }) : t("ai.pro.onay.odak.odakYokCevre", { oran: sayi(odak.oran, 1) })}
        />
      ) : null}
      {amac === "en_yuksek" ? <Notice tone="warn" text={t("ai.pro.onay.odak.enYuksekUyari")} testID="odak-en-yuksek-uyari" /> : null}
      {/* KA KP10 (istem 112): "Konumu tazele" ölçüm taze iken de GÖRÜNÜR (kaydırılan numune / hayvan için); eski uyarısı yalnız eskiyken.
          UX-117: özet kipinde taze konumda Ayrıntılar'da; ESKİYKEN onayın tek çaresi olduğu için gizlenmez. */}
      {tazeleDugmesi && konumEski ? <Notice tone="warn" text={t("ai.pro.onay.odak.konumEskiUyari")} action={tazeleDugmesi} testID="odak-konum-eski" /> : null}
      {detailToggle}
      {detay ? (
        <View style={s.group}>
          <DetailColumns
            beside={beside}
            left={
              <>
                {leftRows}
                {kirli ? null : (
                  <>
                    <DetailRow label={t("ai.pro.onay.odak.satir.doz")} value={t("ai.pro.onay.odak.satir.dozDeger", { doz: sayi(odak.doz_mT), pay: sayi(odak.pay_yuzde, 0) })} testID="odak-doz-satiri" />
                    <DetailRow label={t("ai.pro.onay.odak.satir.beklenen")} value={t("ai.pro.onay.odak.satir.beklenenDeger", { beklenen: sayi(odak.beklenen_mT), tavan: sayi(odak.tavan_mT) })} testID="odak-beklenen" />
                    {duzgunluk ? (
                      <DetailRow label={t("ai.pro.onay.odak.satir.duzgunluk")} value={sayi(odak.oran)} testID="odak-cevre" />
                    ) : (
                      <DetailRow label={t("ai.pro.onay.odak.satir.cevre")} value={t("ai.pro.onay.odak.satir.cevreDeger", { cevre: sayi(odak.cevre_mT), oran: sayi(odak.oran, 1) })} testID="odak-cevre" />
                    )}
                  </>
                )}
              </>
            }
            right={
              <>
                {kirli ? null : (
                  <>
                    <DetailRow label={t("ai.pro.onay.odak.amacEtiket")} value={amacAdi(planAmaci)} testID="odak-amac" />
                    {surus ? (
                      <DetailRow
                        label={t("ai.pro.onay.odak.satir.surus")} testID="odak-surus-kipi"
                        value={
                          surus === "cift"
                            ? t("ai.pro.onay.odak.satir.surusCift")
                            : surus === "tekAc"
                              ? t("ai.pro.onay.odak.satir.surusTekAc", { tepe: sayi(odak.tepe_mT) })
                              : t("ai.pro.onay.odak.satir.surusTekTepe", { ac: sayi(odak.ac_mT), pay: sayi(acPayi(odak), 0) })
                        }
                      />
                    ) : null}
                  </>
                )}
                {rightRows}
              </>
            }
          />
          {!kirli && typeof odak.fizik_tavan_mT === "number" && typeof odak.tavan_mT === "number" && odak.fizik_tavan_mT > odak.tavan_mT * 1.01 ? (
            <Text testID="odak-fizik-tavan" style={s.note}>
              {t("ai.pro.onay.odak.fizikTavan", { tavan: sayi(odak.tavan_mT), fizik: sayi(odak.fizik_tavan_mT) })}
            </Text>
          ) : null}
          {!kirli && odak.duzeltme && typeof odak.duzeltme.kat === "number" ? (
            <Text testID="odak-duzeltme" style={s.note}>
              {t("ai.pro.onay.odak.duzeltme", { kat: sayi(odak.duzeltme.kat), ilk: sayi(odak.duzeltme.ilk_beklenen_mT) })}
            </Text>
          ) : null}
          {/* IK1 · Y386: iki amaç yan yana (aynı hedefte; öbür amaç kendi önerilen dozuyla) — kullanıcı seçer. */}
          {odak.kipler && ayniHedef ? (
            <View testID="odak-kipler">
              <Text style={s.note}>{t("ai.pro.onay.odak.karsilastirmaBaslik")}</Text>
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
                  <Text key={a} testID={`odak-kipler-${a}`} style={a === planAmaci ? s.strong : s.plain}>
                    {metin}
                  </Text>
                );
              })}
            </View>
          ) : null}
          <Text style={s.note}>
            {planAmaci === "en_yuksek" ? t("ai.pro.onay.odak.kaynakEnYuksek") : t("ai.pro.onay.odak.kaynak")}
          </Text>
          {tazeleDugmesi && !konumEski ? <View style={s.start}>{tazeleDugmesi}</View> : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    wrap: { gap: d.space.lg },
    group: { gap: d.space.md },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: d.space.xl },
    column: { flex: 1, minWidth: 0 },
    mapColumn: { width: HARITA_G, gap: d.space.xs },
    doseColumn: { flex: 1, minWidth: 0 },
    map: { gap: d.space.xs, maxWidth: HARITA_G },
    plate: { width: "100%", marginBottom: d.space.xs },
    well: { position: "absolute", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.controlLine },
    wellSelected: { borderWidth: 3, borderColor: colors.accent },
    wellEmpty: { borderStyle: "dashed", backgroundColor: colors.background },
    wellName: { fontSize: d.type.small, fontWeight: "700", lineHeight: d.type.small + 3 },
    wellValue: { fontSize: d.type.small - 1, fontWeight: "500", lineHeight: d.type.small + 1 },
    stale: { opacity: 0.4 },
    scale: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    ramp: { flex: 1, flexDirection: "row", height: d.space.sm, borderRadius: 2, overflow: "hidden" },
    rampStep: { flex: 1 },
    figure: { color: colors.text, fontSize: d.type.figure, fontWeight: "700", fontVariant: ["tabular-nums"] },
    figureUnit: { color: colors.textSecondary, fontSize: d.type.section, fontWeight: "500" },
    requested: { color: colors.textSecondary, fontSize: d.type.body },
    doseRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.md },
    dose: { flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 },
    start: { flexDirection: "row" },
    strong: { color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    plain: { color: colors.text, fontSize: d.type.body },
    note: { color: colors.textSecondary, fontSize: d.type.small },
    good: { color: colors.good, fontSize: d.type.body },
    warn: { color: colors.warn },
    detailRow: { borderBottomWidth: 1, borderBottomColor: colors.line },
  });
