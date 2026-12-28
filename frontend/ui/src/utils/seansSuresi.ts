// Author: mertaygn, cglrgrkn
/**
 * İstem 110 R1 (tezgâh 09-12): 1 dakikadan KISA biten seansın süresi (saniye). Kayıt `duration_minutes`'i aşağı yuvarlanmış tamsayı
 * dakika yazar (< 60 sn → 0) → geçmiş kartı "0 dk", detay "—" diyordu. Süre 0 / boşken başlangıç ve bitiş saatinden (HH:MM[:SS];
 * gece yarısını aşan seans +24 sa) saniye hesaplanır. ≥ 1 dk, bitişsiz (aktif), saati okunamayan ya da tutarsız (≥ 60 sn) kayıtta
 * null → çağıran ESKİ gösterimi kullanır.
 * BG60 · Y776: AI Pro seansında bobinlerin SÜRDÜĞÜ süre (`surus_sn`) yazılıysa saniye ondan gelir — duraklamalı 5 dakikalık seansın 30 saniyesi
 * sürüldüyse "30 sn" yazar (saat farkı 5 dk olduğundan "0 dk" görünüyordu).
 */
export interface SeansSureAlanlari {
  duration_minutes?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  /** AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
}

function saatSaniyesi(v?: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(v ?? "").trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
}

export function kisaSeansSaniyesi(s: SeansSureAlanlari): number | null {
  if (typeof s.duration_minutes === "number" && s.duration_minutes >= 1) return null;
  if (typeof s.surus_sn === "number") return s.surus_sn < 60 ? Math.floor(s.surus_sn) : null;
  const bas = saatSaniyesi(s.start_time);
  const bit = saatSaniyesi(s.end_time);
  if (bas === null || bit === null) return null;
  const fark = bit >= bas ? bit - bas : bit + 86_400 - bas;
  return fark < 60 ? fark : null;
}
