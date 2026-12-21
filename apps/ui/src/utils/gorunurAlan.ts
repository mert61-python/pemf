// Author: mertaygn, cglrgrkn
/**
 * UX-098 · Y561 · Y562 karar 6 (istem 136 G1) — "ekranın kendi ACİL DURDUR düğmesi ŞU AN görünür alanda mı?"
 * ===========================================================================================================
 * Kabuk (AppShell) kayan ACİL DURDUR'u, ekran kendi düğmesini çiziyor diye gizliyordu (A-51); Ana Ekran'ın düğmesi ise telefonda
 * 1 034 px aşağıda (ekran 824) → seans sürerken ilk görünümde basılabilir ACİL DURDUR YOKTU. Gizleme artık yalnız düğme kaydırma
 * alanının İÇİNDE (alt menünün üstünde) iken geçerli; ölçüm yoksa / başarısızsa "görünmüyor" sayılır → kayan düğme GÖRÜNÜR (güvenli yön).
 * Pencere koordinatı (`measureInWindow`) native + web'de aynı; web'de yapışkan (sticky) düğme takıldığı yerde ölçülür.
 */

type Olcu = (x: number, y: number, genislik: number, yukseklik: number) => void;
export type Olculebilir = { measureInWindow?: (cb: Olcu) => void } | null | undefined;

/**
 * @param alan    kaydırma alanı (kabuğun ScrollView'ı)
 * @param altPay  alanın altını örten katman (telefonda alt menü) — düğmenin bu bandın ÜSTÜNDE bitmesi gerekir
 * @param dugme   ekranın kendi ACİL DURDUR düğmesi
 * @param cb      true = düğmenin tamamı görünür alanda
 */
export function dugmeAlandaMi(alan: Olculebilir, altPay: number, dugme: Olculebilir, cb: (gorunur: boolean) => void): void {
  const alanOlc = alan?.measureInWindow;
  const dugmeOlc = dugme?.measureInWindow;
  if (typeof alanOlc !== "function" || typeof dugmeOlc !== "function") {
    cb(false);
    return;
  }
  // Alan yüksekliği 0 (yerleşmemiş) ise h > 0 olan düğme sığamaz → ayrı denetim gerekmez (altPay ≥ 0).
  alanOlc.call(alan, (_ax, ay, _aw, ah) =>
    dugmeOlc.call(dugme, (_x, y, _w, h) => cb(h > 0 && y >= ay && y + h <= ay + ah - altPay)),
  );
}
