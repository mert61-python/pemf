/**
 * AI PRO HEDEF MODELLERİ — profil ↔ model eşlemesinin TEK KAYNAĞI (Faz 3, 2026-09-09).
 *
 * Sahip isteği: araştırma modunda AI Pro'da KEDİ yerine iki model olsun (Fantom Tümör, Petri Kuyu);
 * kedi yalnız veteriner modunda kalsın. Karar #13: gizleme SİMETRİK — kedi araştırmacıda, fantom ve
 * petri veterinerde HİÇ görünmez.
 *
 * ⚠️ Bu tablo tek kaynaktır: hangi profilin hangi modelleri görebildiği başka hiçbir yerde
 * tekrarlanmaz (AI Hub'daki `modes` bölüşümünün AI Pro karşılığı). Kapı:
 * frontend/ui/tests/test_ai_pro_ui_profile_table.py — araştırmacı listesinde "kedi" geçerse KIRMIZI.
 *
 * ⚠️ Backend profil BİLMEZ (AI Pro uçları sahip kararıyla auth-muaf) ve bu tabloya göre yetki
 * VERMEZ; kısıt yalnız arayüzdedir. Güvenlik onay mührüyle sağlanır: `/propose` modeli mühürler,
 * `/start` onu mühürden okur (bkz. ai/ai_pro_target.py).
 *
 * Petri ile SÜRÜŞ üründe açıktır (Y805); `PEMF_PETRI_AIPRO_SURUS=0` onu o cihazda kapatır (fantomun bayrağı yok, Y422). Panel bunu
 * `/ai/pro/status` yanıtındaki `arastirmaAiProAcik` alanından okur, kartta "yalnız görüntüleme" yazar.
 */

/** Tel sözleşmesindeki `model` değeri (backend `ai_pro_hedef.SAGLAYICILAR` anahtarlarıyla AYNI). */
export type HedefModeli = "kedi" | "fantom" | "petri";

/** Profilin AI Pro'da SEÇEBİLECEĞİ modeller. Bilinmeyen profil → kedi (eski davranış). */
export const MODELLER_PROFILE_GORE: Record<string, HedefModeli[]> = {
  veterinarian: ["kedi"],
  researcher: ["fantom", "petri"],
  // Evcil hayvan sahibi profili YALNIZ ANALİZ yapar (sahip kararı) — AI Pro sekmesi yok.
  pet_owner: [],
};

/**
 * Modelin ÇALIŞMASI için `GET /api/ai/hazirlik` envanterinde hazır olması gereken modüller.
 *
 * ⚠️ Y369 (sahip 01-12 / 04-12): hocanın EM doz vekil modelleri (`em_kedi` / `em_fantom` / `em_petri`) SİLİNDİ — envanterde
 * YOKLAR; sürüş ODAK'tan. Kalan ağırlıklar yalnız LOKALİZASYON / tespit içindir: kedi organ (`cat_organ`), petri kuyucuk
 * tespiti (`petri_yolo`, 85,5 MB — eksikken ilk petri isteği FileNotFoundError ile ölüyordu, 2026-09-08 denetimi). Fantom
 * tümör tespiti klasik CV'dir (ağırlık istemez) → boş liste = her zaman hazır.
 */
export const MODUL_GEREKSINIMI: Record<HedefModeli, string[]> = {
  kedi: ["cat_organ"],
  fantom: [],
  petri: ["petri_yolo"],
};

export const VARSAYILAN_MODEL: HedefModeli = "kedi";

import i18n, { type TFunction } from "i18next";
import { Cat, Grid3x3, Target, type LucideIcon } from "lucide-react-native";

export interface ModelProfili {
  /** Kullanıcıya görünen ad (backend `title` ile aynı). */
  baslik: string;
  /** Kart altındaki bir cümlelik açıklama — ne yaptığını kod bilmeyen birine anlatır. */
  aciklama: string;
  /** Kart simgesi. */
  icon: LucideIcon;
  /** Kadrajda aranan ÖZNE ("fantom", "petri plakası") — şerit metinlerinde kullanılır. */
  ozne: string;
  /** Öznenin satır başındaki yazımı ("Petri plakası"). */
  ozneBaslik: string;
  /** Hedeflerin adı ("Tümör", "Kuyu") — kare üstü etiketler ve onay ekranı. */
  hedefEtiketi: string;
  /** Hedef adının cümle içi (küçük harfli) biçimi — dile göre katalogdan (büyük/küçük harf dönüşümü çeviriye yapılmaz). */
  hedefEtiketiKucuk: string;
  /** Hazırlık şeridinde özne aranırken gösterilen yönlendirme. */
  ozneIpucu: string;
}

/** Profil tablosu — metinler çağrı anında katalogdan okunur (dil değişince tazelenir). */
export const modelProfilleri = (): Record<HedefModeli, ModelProfili> => ({
  kedi: {
    baslik: i18n.t("ai.modul.kediOrgan.ad"),
    aciklama: i18n.t("ai.pro.profil.kedi.aciklama"),
    icon: Cat,
    ozne: i18n.t("ai.pro.profil.kedi.ozne"),
    ozneBaslik: i18n.t("ai.pro.profil.kedi.ozneBaslik"),
    hedefEtiketi: i18n.t("ai.pro.profil.kedi.hedefEtiketi"),
    hedefEtiketiKucuk: i18n.t("ai.pro.profil.kedi.hedefEtiketiKucuk"),
    ozneIpucu: i18n.t("ai.pro.profil.kedi.ozneIpucu"),
  },
  fantom: {
    baslik: i18n.t("ai.modul.fantomTumor.ad"),
    aciklama: i18n.t("ai.pro.profil.fantom.aciklama"),
    icon: Target,
    ozne: i18n.t("ai.pro.profil.fantom.ozne"),
    ozneBaslik: i18n.t("ai.pro.profil.fantom.ozneBaslik"),
    hedefEtiketi: i18n.t("ai.pro.profil.fantom.hedefEtiketi"),
    hedefEtiketiKucuk: i18n.t("ai.pro.profil.fantom.hedefEtiketiKucuk"),
    ozneIpucu: i18n.t("ai.pro.profil.fantom.ozneIpucu"),
  },
  petri: {
    baslik: i18n.t("ai.modul.petriKuyu.ad"),
    aciklama: i18n.t("ai.pro.profil.petri.aciklama"),
    icon: Grid3x3,
    ozne: i18n.t("ai.pro.profil.petri.ozne"),
    ozneBaslik: i18n.t("ai.pro.profil.petri.ozneBaslik"),
    hedefEtiketi: i18n.t("ai.pro.profil.petri.hedefEtiketi"),
    hedefEtiketiKucuk: i18n.t("ai.pro.profil.petri.hedefEtiketiKucuk"),
    ozneIpucu: i18n.t("ai.pro.profil.petri.ozneIpucu"),
  },
});

/** Profil için seçilebilir modeller (bilinmeyen/boş profil → kedi; eski davranış korunur). */
export function modelleriAl(userMode?: string | null): HedefModeli[] {
  if (!userMode) return [VARSAYILAN_MODEL];
  const liste = MODELLER_PROFILE_GORE[userMode];
  if (liste === undefined) return [VARSAYILAN_MODEL];
  return liste;
}

/** Model profili (bilinmeyen ad → kedi). */
export function modelProfili(model?: string | null): ModelProfili {
  const profiller = modelProfilleri();
  return profiller[(model as HedefModeli) ?? VARSAYILAN_MODEL] ?? profiller[VARSAYILAN_MODEL];
}

/** Hazırlıkta hasta aranırken ne yapılacağı. Kabin kamerası sabittir: «kamerayı doğrultun» sözüne uyup onu oynatan hekim kabin kalibrasyonunu bozar
 *  → hasta yer değiştirir. Telefonun kendi kamerasında kamera doğrultulur. */
export const aramaSozu = (t: TFunction, kabin: boolean) =>
  kabin ? { ara: t("ai.pro.asama.araKabin"), don: t("ai.pro.asama.donKabin") } : { ara: t("ai.pro.asama.araTelefon"), don: t("ai.pro.asama.donTelefon") };
