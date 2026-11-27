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
export const ESLESMEMIS_KODU = "eslestirilmemis";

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

/** Yanıt "eşleştirilmemiş cihaz" reddi mi? (401 / 403 + makine-okur `kod`; başka gövde / durum → false). */
export function eslesmemisYanitMi(durum: number, govde: unknown): boolean {
  if (durum !== 401 && durum !== 403) return false;
  if (!govde || typeof govde !== "object") return false;
  return (govde as { kod?: unknown }).kod === ESLESMEMIS_KODU;
}
