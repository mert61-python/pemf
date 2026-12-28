// Author: mertaygn, cglrgrkn
/**
 * Serbest yazılmış iletişim alanından ("Dr. Ayşe 0232 555 00 11, dahili 4") aranabilir numara (BG37). `yazi` ekranda gösterilir,
 * `adres` telefona verilir. Numara yoksa null: ad ya da not aranmaz.
 */
export interface AranacakNumara { yazi: string; adres: string }

export function aranacakNumara(metin: string | null | undefined): AranacakNumara | null {
  const yazi = (metin ?? "").match(/\+?\(?\d[\d\s().\-/]{5,}\d/)?.[0];
  if (!yazi) return null;
  const adres = yazi.replace(/[^\d+]/g, "");
  return adres.replace("+", "").length >= 7 ? { yazi, adres: `tel:${adres}` } : null;
}
