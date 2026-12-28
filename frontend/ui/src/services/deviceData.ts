// Author: mertaygn, cglrgrkn
/**
 * BG90 · DA-57 — ekrandaki ve bellekteki kayıtlar (seçili hasta, listeler, son görüntü / sonuç) TEK bir cihazındır; hasta numaraları cihazlar
 * arasında çakışabilir. Telefonun eşleşmesi kalkınca ya da bağlantı BAŞKA cihaza geçince hepsi bırakılır: önceki cihazın hastası yeni cihazda
 * seçili kalmaz, görüntüsü onun aynı numaralı hastasına yazılmaz. Dinleyen: `PemfApp` (seçim + ekran), `AiHubScreen` (son görüntü / sonuç).
 */
const listeners = new Set<() => void>();
let generation = 0;
let connectedTo: string | null = null;

/** Önbellek anahtarına girer: değiştiyse bellekteki kayıtlar önceki cihazın. */
export const deviceDataGeneration = (): number => generation;

export function forgetDeviceData(): void {
  generation += 1;
  listeners.forEach((listener) => listener());
}

/** Bağlantı ARTIK bu cihaza (adres uygulandıktan SONRA çağrılır → yeniden kurulan ekran yeni cihazdan okur). Başka cihaza geçildiyse `true`. */
export function deviceConnected(deviceId: string | null | undefined): boolean {
  if (!deviceId || deviceId === connectedTo) return false;
  const switched = connectedTo !== null;
  connectedTo = deviceId;
  if (switched) forgetDeviceData();
  return switched;
}

export function onDeviceDataForgotten(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
