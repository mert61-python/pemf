// Author: mertaygn, cglrgrkn
/**
 * Araştırma sonucunun başlığı: sonuç ekranı, "son analiz" kartı ve Geçmiş aynı cümleyi buradan alır. GK6 YENİ-B8: ekran "Kronik böbrek hastalığı
 * olası" derken kart kaydın ham özetini ("Kronik Böbrek Hastalığı (KBH) var %100") yazıyordu.
 */
import i18n from "i18next";
import type { PemfKapisi } from "@/components/domain/PemfGateBox";
import { localeUpperCase } from "@/utils/localeUpperCase";
import { measureText } from "@/utils/measureText";

interface Kuyu { label?: string; organ_id?: number }
interface Tespit { class_name: string; conf?: number }
/** Yanıtın (ya da kayıttaki kopyasının) başlığa giren alanları. */
export interface ArastirmaSonucu {
  label?: string; top_1_class?: string; n_tumor?: number;
  class_counts?: Record<string, number>; detections?: Tespit[];
  n_patients?: number; predictions?: { prediction?: string }[];
  n_wells?: number; n_cancer?: number; n_healthy?: number; wells?: Kuyu[]; pemf_kapisi?: PemfKapisi;
  closure?: { closure_pct?: number } | null;
}

export const ckdBasligi = (r: ArastirmaSonucu): string => (r.label === "ckd" ? i18n.t("ai.ckd.sonuc.ckdOlasi") : i18n.t("ai.ckd.sonuc.saglikli"));

/** Histopatoloji sınıf kimliği → derecenin adı; bilinmeyen kimlik ham yazılır. */
const DERECE = new Map([
  ["grade0", () => i18n.t("ai.patoloji.derece.g0")], ["grade1", () => i18n.t("ai.patoloji.derece.g1")], ["grade2", () => i18n.t("ai.patoloji.derece.g2")],
  ["grade3", () => i18n.t("ai.patoloji.derece.g3")], ["grade4", () => i18n.t("ai.patoloji.derece.g4")],
]);
export const dereceAdi = (kimlik: string): string => DERECE.get(kimlik)?.() ?? kimlik;

/** UX-048: CT taş / kist bulgusunda "olası" eşiği (%) — en yüksek güven bunun altındaysa başlık kesin konuşmaz. K-b22 #6: ekranda yazılan
 *  yuvarlanmış yüzdeyle ölçülür (`guvenBandi` ilkesi) — "güven düşük, en çok %50" denmez. */
const CT_DUSUK_GUVEN = 50;
export const ctDusukGuvenli = (d: Tespit): boolean => typeof d.conf === "number" && Math.round(d.conf * 100) < CT_DUSUK_GUVEN;

export function ctOzeti(r: ArastirmaSonucu) {
  const sayi = (sinif: string) => r.class_counts?.[sinif] ?? 0;
  const [tas, kist, doku] = [sayi("Kidney Stone"), sayi("Kidney Cyst"), sayi("Kidney")];
  // UX-048: taş / kist tespitlerinin HEPSİ %50'nin altındaysa başlık "olası" der (güveni bilinmeyen tespit düşük SAYILMAZ).
  const bulgular = (r.detections ?? []).filter((d) => d.class_name === "Kidney Stone" || d.class_name === "Kidney Cyst");
  const dusukGuven = bulgular.length > 0 && bulgular.every(ctDusukGuvenli);
  const parcalar = [tas > 0 ? i18n.t("ai.ct.bulguTas", { count: tas }) : "", kist > 0 ? i18n.t("ai.ct.bulguKist", { count: kist }) : ""].filter(Boolean).join(" + ");
  const bulgu = dusukGuven ? i18n.t("ai.ct.olasi", { parcalar }) : i18n.t("ai.ct.bulgu", { parcalar });
  const baslik = parcalar ? localeUpperCase(bulgu.slice(0, 1)) + bulgu.slice(1) : doku > 0 ? i18n.t("ai.ct.bulguYok") : i18n.t("ai.ct.dokuYok");
  return { tas, kist, doku, dusukGuven, baslik };
}

export function rnaOzeti(r: ArastirmaSonucu) {
  const ornekler = r.predictions ?? [];
  const kirc = ornekler.filter((p) => p.prediction === "KIRC").length;
  const n_patients = r.n_patients ?? ornekler.length;
  return { kirc, n_patients, baslik: kirc > 0 ? i18n.t("ai.rna.sonuc.kircVar", { kirc, n_patients }) : i18n.t("ai.rna.sonuc.kircYok") };
}

export const kanserMi = (w: Kuyu): boolean => w.label === "cancer" || w.organ_id === 1;

export function petriOzeti(r: ArastirmaSonucu) {
  const kuyular = r.wells ?? [];
  // Sayı gelmezse kuyu listesinden sayılır (başlıkta boş sayı ya da "hepsi sağlıklı" çıkmasın).
  const count = r.n_wells ?? kuyular.length;
  const nc = r.n_cancer ?? kuyular.filter(kanserMi).length;
  const n_healthy = r.n_healthy ?? count - nc;
  // UX-044: kanser eşikleri kontrol kuyucuğuyla doğrulanmadıysa (sunucu VARSAYIM `kanser_esikleri`) başlık KESİN konuşmaz.
  const dogrulanmamis = !!r.pemf_kapisi?.varsayimlar?.some((v) => v?.kod === "kanser_esikleri");
  // BG55: sonucu bilinen kontrol kuyucuğu yanlış sınıflandıysa kanser / sağlıklı sayıları bu plakada anlamsız → sayı başlıkta yazmaz.
  const kontrolYanlis = !!r.pemf_kapisi?.nedenler?.some((n) => n === "control_cancer_missed" || n === "control_healthy_flagged");
  // Göz P3-2 / GA-4: ızgara görüntüden doğrulanamadıysa ya da plaka kadrajdan taşıyorsa kuyular yanlış yerden okunmuş, bir kısmı hiç
  // görülmemiş olabilir: «kanser bulgusu yok» denmez.
  const izgaraSupheli = !kontrolYanlis && !!r.pemf_kapisi?.nedenler?.some((n) => n === "few_candidates" || n === "ecc_failed" || n === "plate_cropped");
  const sayilar = { count, nc, n_healthy };
  const baslik = kontrolYanlis ? i18n.t("ai.petri.sonuc.baslikKontrolYanlis", { count })
    : izgaraSupheli ? i18n.t("ai.petri.sonuc.baslikIzgara", { count })
    : nc > 0 ? (dogrulanmamis ? i18n.t("ai.petri.sonuc.baslikDogrulanmamis", sayilar) : i18n.t("ai.petri.sonuc.baslik", sayilar))
      : dogrulanmamis ? i18n.t("ai.petri.sonuc.baslikKanserYokDogrulanmamis", sayilar) : i18n.t("ai.petri.sonuc.hepsiSaglikli", sayilar);
  return { ...sayilar, kontrolYanlis, izgaraSupheli, baslik };
}

/** Kabin karesinde fantom kalınlığı girilmemiş: fantomun dışındaki yerler de odak sayılabilir → tespit için kesin konuşulmaz (sahip kararı Y789).
 *  Sunucu bu nedeni yalnız kalibrasyonu yapılmış kabin kamerasının karesinde yazar; dosyadan fotoğrafta yoktur. */
export const fantomKalinligiEksik = (kapi?: PemfKapisi | null): boolean => Array.isArray(kapi?.nedenler) && kapi.nedenler.includes("fantom_ayari_yok");

export const fantomBasligi = (r: ArastirmaSonucu): string =>
  !r.n_tumor ? i18n.t("ai.fantom.odak.yok")
    : fantomKalinligiEksik(r.pemf_kapisi) ? i18n.t("ai.fantom.odak.baslikOlasi", { count: r.n_tumor }) : i18n.t("ai.fantom.odak.baslik", { count: r.n_tumor });

export const kapanmaBasligi = (r: ArastirmaSonucu): string =>
  i18n.t("ai.scratch.kapanma", { yuzde: i18n.t("ai.ortak.yuzde", { deger: r.closure?.closure_pct == null ? "—" : measureText(r.closure.closure_pct) }) });

/** Modül → kayıttaki yanıttan başlık. Başlığın dayandığı alan kayıtta yoksa (eski kayıt) boş. */
const KAYITTAN = new Map<unknown, (r: ArastirmaSonucu) => string>([
  ["kidney_disease", (r) => (r.label ? ckdBasligi(r) : "")],
  ["histopath", (r) => dereceAdi(r.top_1_class ?? "")],
  ["kidney_ct", (r) => (r.class_counts ? ctOzeti(r).baslik : "")],
  ["kidney_rna", (r) => (r.predictions ? rnaOzeti(r).baslik : "")],
  ["em_petri", (r) => (r.n_wells == null ? "" : petriOzeti(r).baslik)],
  ["em_fantom", (r) => (r.n_tumor == null ? "" : fantomBasligi(r))],
  ["cell_scratch", (r) => (typeof r.closure?.closure_pct === "number" ? kapanmaBasligi(r) : "")],
]);

/** Kaydın başlığı; araştırma modülü değilse ya da kayıt ayrıntısızsa boş (çağıran kayıttaki özeti yazar). */
export const kayitBasligi = (modul: unknown, yanit: unknown): string => KAYITTAN.get(modul)?.((yanit ?? {}) as ArastirmaSonucu) ?? "";
