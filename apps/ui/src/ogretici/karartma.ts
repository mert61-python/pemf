// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — öğretici KARARTMA geometrisi (saf; çizim `OgreticiKatmani`'nda).
 *
 * Ekran karartılır, vurgulanan GERÇEK öğe ve her ACİL DURDUR öğesi DELİK kalır (karartılmaz, dokunulabilir — senaryo §1 şart 3, kabul (4)).
 * Karartma, deliklerin DIŞINDA kalan alanı kaplayan dikdörtgenlerden oluşur (yatay şeritlere böl → şeritte deliklerin x aralıklarının
 * tümleyeni). Dikdörtgenler dokunuşu yakalar ("yanlış yere" — senaryo §2); delikler dokunuşu gerçek öğeye geçirir.
 *
 * GÜVENLİK KURALI (fail-safe): ekranda bir ACİL DURDUR öğesi VAR ama konumu ÖLÇÜLEMİYORSA karartma HİÇ çizilmez (`null`) — karartmanın
 * ACİL DURDUR'u örtme olasılığı sıfır. Hedef ölçülemezse de karartma yok (balon yine görünür).
 */

export interface Dikdortgen {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Ölçüm sonucu: `null` = öğe ekranda var ama ölçülemedi; `undefined` = öğe ekranda YOK. */
export type Olcum = Dikdortgen | null | undefined;

/** Deliğin çevresine bırakılan pay (vurgu çerçevesi taşmasın, ACİL DURDUR kenarı da örtülmesin). */
export const DELIK_PAYI = 6;

function genislet(d: Dikdortgen, pay: number, ekran: Dikdortgen): Dikdortgen {
  const x = Math.max(ekran.x, d.x - pay);
  const y = Math.max(ekran.y, d.y - pay);
  const sag = Math.min(ekran.x + ekran.w, d.x + d.w + pay);
  const alt = Math.min(ekran.y + ekran.h, d.y + d.h + pay);
  return { x, y, w: Math.max(0, sag - x), h: Math.max(0, alt - y) };
}

/**
 * Karartma parçaları. `hedef` vurgulanan öğe; `acilDurdurlar` ekrandaki her ACİL DURDUR öğesinin ölçümü.
 * Dönüş `null` → KARARTMA YOK (fail-safe: hedef ya da herhangi bir ACİL DURDUR ölçülemedi).
 */
export function karartmaParcalari(ekran: Dikdortgen, hedef: Olcum, acilDurdurlar: Olcum[]): Dikdortgen[] | null {
  if (!hedef) return null;
  if (acilDurdurlar.some((a) => a === null)) return null;
  const delikler = [hedef, ...acilDurdurlar.filter((a): a is Dikdortgen => !!a)]
    .map((d) => genislet(d, DELIK_PAYI, ekran))
    .filter((d) => d.w > 0 && d.h > 0);
  const kesimler = new Set<number>([ekran.y, ekran.y + ekran.h]);
  for (const d of delikler) {
    kesimler.add(d.y);
    kesimler.add(d.y + d.h);
  }
  const ys = [...kesimler].filter((y) => y >= ekran.y && y <= ekran.y + ekran.h).sort((a, b) => a - b);
  const parcalar: Dikdortgen[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const ust = ys[i];
    const alt = ys[i + 1];
    const araliklar = delikler
      .filter((d) => d.y < alt && d.y + d.h > ust)
      .map((d) => [d.x, d.x + d.w] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let x = ekran.x;
    for (const [bas, son] of araliklar) {
      if (bas > x) parcalar.push({ x, y: ust, w: bas - x, h: alt - ust });
      x = Math.max(x, son);
    }
    if (x < ekran.x + ekran.w) parcalar.push({ x, y: ust, w: ekran.x + ekran.w - x, h: alt - ust });
  }
  return parcalar;
}

/** İki dikdörtgen kesişiyor mu (kenar teması kesişme DEĞİL) — kapı testi ve balon yerleşimi için. */
export function kesisir(a: Dikdortgen, b: Dikdortgen): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Balon yeri: hedefin altında yer varsa altı, yoksa üstü; telefonda (dar) tam genişlik. Hedef yoksa ekranın alt üçte biri. */
export function balonYeri(ekran: Dikdortgen, hedef: Dikdortgen | null | undefined, balonYuksekligi: number, dar: boolean): { ust: number } {
  if (!hedef) return { ust: Math.max(ekran.y, ekran.y + ekran.h - balonYuksekligi - 24) };
  const altBosluk = ekran.y + ekran.h - (hedef.y + hedef.h + DELIK_PAYI);
  if (altBosluk >= balonYuksekligi + 12) return { ust: hedef.y + hedef.h + DELIK_PAYI + 8 };
  const ustBosluk = hedef.y - DELIK_PAYI - ekran.y;
  if (ustBosluk >= balonYuksekligi + 12 || !dar) return { ust: Math.max(ekran.y, hedef.y - DELIK_PAYI - 8 - balonYuksekligi) };
  return { ust: Math.max(ekran.y, ekran.y + ekran.h - balonYuksekligi - 8) };
}
