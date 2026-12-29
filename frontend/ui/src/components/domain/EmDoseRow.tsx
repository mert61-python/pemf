// Author: mertaygn, cglrgrkn
/**
 * Araştırma hattı (fantom / petri) bölge satırı: konum metni + ALAN (CV ölçümü) + piksel kipi notu.
 *
 * ⚠️ Y369 (sahip 01-12 / 04-12): hocanın EM doz vekil modelleri silindi — satırdaki E_kanser · E_sağlıklı gösterimi KALKTI
 * (backend bölge / kuyu öğelerinde doz ve E HESAPLAMAZ). ALAN kalır: tespitin (CV) ölçümüdür, doz modelinin değil (3a).
 * ⚠️ D1.E07 (İG-5.76): mm² yoksa (piksel kipi) piksel alanı px² olarak AÇIKÇA yazılır — px² "mm²" etiketiyle gösterilmez.
 * INC-B-8 (istem 136B G5-AI3): `AlanSatiri` bileşeni SİLİNDİ — UX-043'ten beri satırı AiHubScreen `bolgeParcalari` (alanMetni +
 * `kontrol.emDoz.alanSatiri`) yazıyor; çağıranı / testi kalmamıştı (tam jest küresel işlev / satır eşiği %100'ün altına düşüyordu).
 */
import i18n from "i18next";
import { ondalikMetni } from "@/i18n/lang";

export interface AlanBolgesi {
  area_mm2?: number | null;
  area_px?: number | null;
}

export function alanMetni(r: AlanBolgesi): string {
  if (typeof r.area_mm2 === "number" && Number.isFinite(r.area_mm2)) return `${ondalikMetni(r.area_mm2, 1)} mm²`;
  if (typeof r.area_px === "number" && Number.isFinite(r.area_px)) {
    return i18n.t("kontrol.emDoz.pikselAlan", { px: Math.round(r.area_px) });
  }
  return "—";
}

/** D1.100 (B-5.16): konum çözülemediyse (ışın hedef düzlemini geçerli noktada kesmiyor) "(0, 0, 0)" değil açıkça söylenir. */
export function konumMetni(c: number[] | null | undefined, birim: string): string {
  if (!Array.isArray(c) || c.length < 3 || !c.every((v) => typeof v === "number" && Number.isFinite(v))) {
    return i18n.t("kontrol.emDoz.konumYok");
  }
  return `(${c.slice(0, 3).map((v) => ondalikMetni(v, 1)).join(" / ")}) ${birim}`; // virgüllü ondalık virgülle ayrılmaz
}

/** Piksel kipinde sonuç kartının açıklaması; `olcekGirdisi` ölçeği hangi alanın verdiğini söyler. */
export function pikselKipiNotu(olcekGirdisi: string): string {
  return (
    i18n.t("kontrol.emDoz.pikselNotu", { olcekGirdisi })
  );
}
