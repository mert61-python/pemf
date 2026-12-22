// Author: mertaygn, cglrgrkn
import { etkinBicimYereli, ondalikMetni } from "@/i18n/dil";
import { kayitYogunlugu, olculenAlanOrt } from "@/utils/yogunlukGosterimi";

/**
 * UX-026 (Y562) + Y306: Seans Geçmişi kartı ve Seans Detayı'ndaki mT dile göre ondalık ("1,5 mT" · EN "1.5 mT") — Ana Ekran / Kontrol'ün
 * `canliYogunluk`u gibi. Anlam `kayitYogunlugu` / `olculenAlanOrt` ile AYNI (reçetesiz / 0 → "—", ölçülmeyen → "—", D1.89); yalnız
 * ondalık ayırıcı etkin dilden. Ayrı dosya: SessionDetailModal'ı sahteleyen Geçmiş testleri yardımcıyı da kaybetmesin.
 * ⚠️ TEK KAYNAK hedefi `utils/yogunlukGosterimi.ts` (bu şeridin dosyası değil — iki işlevin kendisi noktalı; raporda [KOORDİNATÖR]):
 * o dosya Y306'ya geçince bu sarmalayıcılar silinir.
 */
export function kayitMtMetni(mt: number | null | undefined): string {
  const ham = kayitYogunlugu(mt);
  return ham === "—" ? ham : `${(mt as number).toLocaleString(etkinBicimYereli(), { useGrouping: false, maximumFractionDigits: 3 })} mT`;
}

export function olculenMtMetni(mt: number | null | undefined): string {
  return olculenAlanOrt(mt) === "—" ? "—" : `${ondalikMetni(mt as number, 2)} mT`;
}
