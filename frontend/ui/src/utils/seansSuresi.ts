// Author: mertaygn, cglrgrkn
/**
 * İstem 110 R1 (tezgâh 09-12): 1 dakikadan KISA biten seansın süresi (saniye). Kayıt `duration_minutes`'i aşağı yuvarlanmış tamsayı
 * dakika yazar (< 60 sn → 0) → geçmiş kartı "0 dk", detay "—" diyordu. Süre 0 / boşken başlangıç ve bitiş saatinden (HH:MM[:SS];
 * gece yarısını aşan seans +24 sa) saniye hesaplanır. ≥ 1 dk, bitişsiz (aktif), saati okunamayan ya da tutarsız (≥ 60 sn) kayıtta
 * null → çağıran ESKİ gösterimi kullanır.
 */
export interface SeansSureAlanlari {
  duration_minutes?: number | null;
  start_time?: string | null;
  end_time?: string | null;
}

function saatSaniyesi(v?: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v ?? "").trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

export function kisaSeansSaniyesi(s: SeansSureAlanlari): number | null {
  if (typeof s.duration_minutes === "number" && s.duration_minutes >= 1) return null;
  const bas = saatSaniyesi(s.start_time);
  const bit = saatSaniyesi(s.end_time);
  if (bas === null || bit === null) return null;
  const fark = bit >= bas ? bit - bas : bit + 86_400 - bas;
  return fark < 60 ? fark : null;
}
