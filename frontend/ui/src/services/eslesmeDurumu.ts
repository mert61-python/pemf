// Author: mertaygn, cglrgrkn
/**
 * eslesmeDurumu — "bu cihaz eşleştirilmemiş" sinyalinin TEK kaynağı (LE1 · istem 68 · sahip Y329).
 *
 * Backend klinik ağındaki eşleştirilmemiş cihaza 401 / 403 + `kod: "eslestirilmemis"` döner (ileti eylem söyler: "Bu cihaz
 * eşleştirilmemiş — cihaz ekranındaki eşleştirme kodunu girin."). Arayüz METNE göre dallanmaz (i18n §4.8): `apiClient` bu kodu görünce
 * `eslesmeGerekli()` çağırır; `AppShell` dinler → eşleştirme rehberi BİR KEZ kendiliğinden açılır, kapatılırsa şerit kalır (telefon
 * KİLİTLENMEZ; ACİL DURDUR eşleştirmesiz de çalışır — backend'de anahtarsız). Kodla eşleştirme başarılı olunca
 * (`services/pairing.cihazaBaglan`) `eslesmeTamam()` → şerit kalkar.
 */
import { kimlikReddiniSil } from "@/services/tanitimGecidi";

export const ESLESMEMIS_KODU = "eslestirilmemis";

/**
 * TE-14 (i) (tezgâh 15-12 20:16, telefon günlüğü): eşleşmesiz telefonda ekranların yoklamaları AYNI korumalı uçları birkaç saniyede bir
 * yineliyor, her biri 401 alıyordu (pil / ağ). Aynı adres + aynı anahtar + aynı uç reddedildiyse yanıt bu süre içinde değişmez: istek
 * ağa ÇIKMAZ, son ret yinelenir. Anahtar ya da adres değişince (eşleşme, başka cihaz) anahtar farklıdır → istek HEMEN gider. YALNIZ GET;
 * POST (ACİL DURDUR / STOP dahil) bu belleğe HİÇ bakmaz.
 */
export const ESLESMEMIS_TEKRAR_MS = 30000;
export interface EslesmemisRet {
  durum: number;
  detail: string | undefined;
  govde: unknown;
}
const retler = new Map<string, EslesmemisRet & { zaman: number }>();

export function eslesmemisRetKaydet(anahtar: string, ret: EslesmemisRet): void {
  retler.set(anahtar, { ...ret, zaman: Date.now() }); // uç başına tek kayıt; eşleşince hepsi silinir
}

/** Bu uç + anahtar az önce "eşleştirilmemiş" diye reddedildiyse o ret; süresi geçtiyse / yoksa null. */
export function eslesmemisSonRet(anahtar: string): EslesmemisRet | null {
  const r = retler.get(anahtar);
  return r && Date.now() - r.zaman < ESLESMEMIS_TEKRAR_MS ? r : null;
}

type Dinleyici = (gerekli: boolean) => void;
const dinleyiciler = new Set<Dinleyici>();
let gerekli = false;

export function eslesmeGerekliMi(): boolean {
  return gerekli;
}

function bildir(): void {
  dinleyiciler.forEach((d) => d(gerekli));
}

export function eslesmeGerekli(): void {
  if (gerekli) return;
  gerekli = true;
  bildir();
}

export function eslesmeTamam(): void {
  retler.clear(); // eşleşme tamam → hiçbir uç eski reddi beklemez
  kimlikReddiniSil(); // INC-A-76 (2): tanıtımdaki Durdur kararı da (tek HTTP okuması sonuçsuz kalırsa ret bayat kalıyordu)
  if (!gerekli) return;
  gerekli = false;
  bildir();
}

export function eslesmeDinle(d: Dinleyici): () => void {
  dinleyiciler.add(d);
  return () => {
    dinleyiciler.delete(d);
  };
}

/** DA-13: eşleştirme rehberi kabukta (`AppShell`) çizilir; içerikteki "eşleştirin" düğmesi onu buradan açtırır. */
const rehberAcicilar = new Set<(changingDevice: boolean) => void>();
export function eslesmeRehberiniAc(): void {
  rehberAcicilar.forEach((ac) => ac(false));
}
/** DA-57: aynı rehber, cihaza BAĞLIYKEN başka cihaza geçmek için ("bulunamadı / yeniden dene" yerine yalnız kod). */
export function openChangeDeviceGuide(): void {
  rehberAcicilar.forEach((ac) => ac(true));
}
export function eslesmeRehberiDinle(ac: (changingDevice: boolean) => void): () => void {
  rehberAcicilar.add(ac);
  return () => {
    rehberAcicilar.delete(ac);
  };
}

/** Yanıt "eşleştirilmemiş cihaz" reddi mi? (401 / 403 + makine-okur `kod`; başka gövde / durum → false). */
export function eslesmemisYanitMi(durum: number, govde: unknown): boolean {
  if (durum !== 401 && durum !== 403) return false;
  if (!govde || typeof govde !== "object") return false;
  return (govde as { kod?: unknown }).kod === ESLESMEMIS_KODU;
}
