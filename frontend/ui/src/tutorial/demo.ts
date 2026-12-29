// Author: mertaygn, cglrgrkn
/**
 * GÖSTERİM KİPİ (senaryo §9, INC-A-64 (2)(3)) — programı birine göstermek: profil seçim ekranındaki tek düğme (tek bölüm kuruluysa Ayarlar'da,
 * Y791), tanıtım verisiyle kurulu profilleri sırayla gezer. İçerik (adımlar) B / E bölüm dosyasından `gosterimKaydet` ile gelir; burada
 * defter + istek (Ayarlar'dan istek geçmez: `gosterimBaslat`). Her adım profilini söyler: motor profil değişimini YALNIZ
 * bu kipte sürdürür (INC-A-60: normal bölümde profil değişince tanıtım kapanır).
 * Bilgisayarda kurulu OLMAYAN profilin adımları atlanır (`installedModes` — kurulu olmayan profil gösterimle de açılmaz).
 */
import type { UserMode } from "@/context/UserModeContext";
import type { Adim, Bolum, Cihaz } from "@/tutorial/engine";

export type Profil = Exclude<UserMode, null>;
export interface Gosterim extends Bolum {
  adimlar: (Adim & { profil: Profil })[];
}

const defter = new Map<Cihaz, Gosterim>();

export function gosterimKaydet(cihaz: Cihaz, g: Gosterim): void {
  defter.set(cihaz, g);
}

/** Bu cihazda oynatılacak gösterim (kurulu profillerin adımları); adım kalmazsa / kayıtlı değilse null → düğme çizilmez. */
export function gosterimBolumu(cihaz: Cihaz, kurulu: Set<Profil> | null): Gosterim | null {
  const g = defter.get(cihaz);
  if (!g) return null;
  const adimlar = kurulu ? g.adimlar.filter((a) => kurulu.has(a.profil)) : g.adimlar;
  return adimlar.length > 0 ? { ...g, adimlar } : null;
}

/** Yalnız TEST: defteri ve bekleyen isteği boşalt. */
export function gosterimiBosalt(): void {
  defter.clear();
  istek = false;
}

// Düğme profil seçim ekranında, motor ise profil seçilince kurulan ağaçta → istek tek kullanımlık olarak burada bekler.
let istek = false;
export function gosterimIste(): void {
  istek = true;
}
export function gosterimIsteginiAl(): boolean {
  const vardi = istek;
  istek = false;
  return vardi;
}
