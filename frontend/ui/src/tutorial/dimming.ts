// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — öğretici KARARTMA geometrisi (saf; çizim `TutorialLayer`'nda).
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

function ortusme(a: Dikdortgen, b: Dikdortgen): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** İki dikdörtgenin ortak alanı (yoksa eni / boyu 0). */
export const kesisim = (a: Dikdortgen, b: Dikdortgen): Dikdortgen => genislet(a, 0, b);

/** Alanın, telefonun alt menüsünün üstünde kalan kısmı (menü çizilmiyorsa alanın kendisi). */
export const menununUstu = (alan: Dikdortgen, menu: Olcum): Dikdortgen =>
  menu ? { ...alan, h: Math.max(0, Math.min(alan.y + alan.h, menu.y) - alan.y) } : alan;

/**
 * Vurgu çerçevesi (YENİ-B9): öğenin `pay` kadar dışından geçer. Öğe görünür `alan`dan taşıyorsa (alt menünün arkası, başlığın altı) çerçeve
 * alanın içinde kalır; hiçbir yeri görünmüyorsa `null`. 1 px'e kadar taşma sayılmaz (kesirli piksel).
 */
export function halkaKutusu(hedef: Dikdortgen, alan: Dikdortgen, pay: number): Dikdortgen | null {
  const gorunen = kesisim(hedef, alan);
  if (gorunen.w <= 0 || gorunen.h <= 0) return null;
  if (hedef.w - gorunen.w > 1 || hedef.h - gorunen.h > 1) return genislet(hedef, pay, alan);
  return { x: hedef.x - pay, y: hedef.y - pay, w: hedef.w + 2 * pay, h: hedef.h + 2 * pay };
}

/** Hedefin çoğu görünür alanda mı (alandan büyük hedefte alanın üçte biri yeter). */
export function gorunurMu(ekran: Dikdortgen, hedef: Dikdortgen): boolean {
  const gorunen = ortusme(ekran, hedef);
  return gorunen > 0 && gorunen >= Math.min(hedef.w * hedef.h * 0.6, (ekran.w * ekran.h) / 3);
}

/**
 * Karartma parçaları. `hedef` vurgulanan öğe; `acilDurdurlar` ekrandaki her ACİL DURDUR öğesinin ölçümü; `goster` balonun söz ettiği öteki
 * öğeler (INC-A-69 (3)) — ölçülemeyeni yok sayılır.
 * Dönüş `null` → KARARTMA YOK (fail-safe: hedef ya da herhangi bir ACİL DURDUR ölçülemedi; hedef görünür alanın dışında — kullanıcı
 * kaydırabilsin, INC-A-62 (6)).
 */
export function karartmaParcalari(ekran: Dikdortgen, hedef: Olcum, acilDurdurlar: Olcum[], goster: Olcum[] = []): Dikdortgen[] | null {
  if (!hedef || !gorunurMu(ekran, hedef)) return null;
  if (acilDurdurlar.some((a) => a === null)) return null;
  const delikler = [hedef, ...acilDurdurlar, ...goster]
    .filter((a): a is Dikdortgen => !!a)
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

/** Balonun gerçek boyutu (çizildikten sonra ölçülür). */
export interface Boyut {
  w: number;
  h: number;
}

/** Balonun ekran kenarına ve hedefe uzaklığı. */
export const BALON_BOSLUGU = 8;

/** Balona göre hedefin yönü ("Şuraya dokunun" oku). */
export type HedefYonu = "yukari" | "asagi" | "sol" | "sag";

function yonBul(balon: Dikdortgen, hedef: Olcum): HedefYonu {
  if (!hedef || hedef.y + hedef.h <= balon.y) return "yukari";
  if (hedef.y >= balon.y + balon.h) return "asagi";
  return hedef.x + hedef.w / 2 < balon.x + balon.w / 2 ? "sol" : "sag";
}

/**
 * Balon yeri (INC-A-62 (4)(6) · DG-8 / PLT-4 / PLT-7). `ekran` kullanılabilir alan (TANITIM şeridinin ALTI), `balon` ÖLÇÜLEN boyut.
 *  - ACİL DURDUR ile kesişen yer YASAK — her aday yeniden denetlenir (eskiden sabit 56 px'e alınıp bakılmıyordu);
 *  - hedefin ve açık pencerenin düğmelerinin üstü pahalı: örtmeyen yer varken seçilmez;
 *  - ekrandan taşan aday içeri çekilir; hiç uygun yer yoksa `null` → balon çizilmez, şerit ve [Tanıtımdan çık] kalır.
 * Tercih sırası: `ortada` istenirse ekranın ortası (dil sorusu, tasarım s. 76, 125); bilgisayarda hedefin sağı, solu, altı, üstü; dar ekranda altı, üstü; sonra ekranın altı, üstü ve ACİL DURDUR'ların yanı.
 */
export function balonYerlestir(
  ekran: Dikdortgen, hedef: Olcum, acilDurdurlar: Olcum[], kacin: Dikdortgen[], balon: Boyut, dar: boolean, ortada = false,
): { x: number; y: number; yon: HedefYonu } | null {
  const enSag = ekran.x + ekran.w - BALON_BOSLUGU - balon.w;
  const enAlt = ekran.y + ekran.h - BALON_BOSLUGU - balon.h;
  const enSol = ekran.x + BALON_BOSLUGU;
  const enUst = ekran.y + BALON_BOSLUGU;
  if (enSag < enSol || enAlt < enUst) return null;
  const orta = ekran.x + (ekran.w - balon.w) / 2;
  const uzak = DELIK_PAYI + BALON_BOSLUGU;
  const acil = acilDurdurlar.filter((a): a is Dikdortgen => !!a);
  const adaylar: [number, number][] = ortada ? [[orta, ekran.y + (ekran.h - balon.h) / 2]] : [];
  if (hedef) {
    const hx = hedef.x + hedef.w / 2 - balon.w / 2;
    const hy = hedef.y + hedef.h / 2 - balon.h / 2;
    if (!dar) adaylar.push([hedef.x + hedef.w + uzak, hy], [hedef.x - uzak - balon.w, hy]);
    adaylar.push([hx, hedef.y + hedef.h + uzak], [hx, hedef.y - uzak - balon.h]);
  }
  adaylar.push([orta, enAlt], [orta, enUst]);
  for (const a of acil) for (const x of [orta, enSol, enSag]) adaylar.push([x, a.y - uzak - balon.h], [x, a.y + a.h + uzak]);
  let en: { x: number; y: number } | null = null;
  let enAz = Infinity;
  for (const [ax, ay] of adaylar) {
    const k = { x: Math.min(Math.max(ax, enSol), enSag), y: Math.min(Math.max(ay, enUst), enAlt), w: balon.w, h: balon.h };
    if (acil.some((a) => kesisir(k, { x: a.x - DELIK_PAYI, y: a.y - DELIK_PAYI, w: a.w + 2 * DELIK_PAYI, h: a.h + 2 * DELIK_PAYI }))) continue;
    const bedel = (hedef ? ortusme(k, hedef) * 10 : 0) + kacin.reduce((t, d) => t + ortusme(k, d), 0);
    if (bedel < enAz) {
      enAz = bedel;
      en = { x: k.x, y: k.y };
    }
  }
  return en && { ...en, yon: yonBul({ ...en, ...balon }, hedef) };
}
