// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — Ayarlar ▸ "Dijital ikize canlı kamera görüntüsü" anahtarı. CİHAZ başına istemci ayarı
 * (AsyncStorage; hesaptan / sunucudan bağımsız), VARSAYILAN KAPALI: kayıt yoksa ya da okunamazsa kapalı. Değişiklik açık ekranlara anında
 * bildirilir (Simülasyon sekmesi akışı durdurur / başlatır).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

export const IKIZ_KAMERA_ANAHTARI = "@pemf_ikiz_kamera";

let onbellek: boolean | null = null;
const dinleyiciler = new Set<(acik: boolean) => void>();

/** Kayıtlı değer ("1" → açık; başka her şey / hata → KAPALI). İlk okumadan sonra bellekten. */
export async function ikizKameraAyariOku(): Promise<boolean> {
  if (onbellek !== null) return onbellek;
  let acik = false;
  try {
    acik = (await AsyncStorage.getItem(IKIZ_KAMERA_ANAHTARI)) === "1";
  } catch {
    acik = false;
  }
  if (onbellek === null) onbellek = acik;
  return onbellek;
}

/** Yeni değer hemen geçerli (dinleyicilere bildirilir); diske yazılamazsa false (bu oturum için yine geçerli). */
export async function ikizKameraAyariYaz(acik: boolean): Promise<boolean> {
  onbellek = acik;
  dinleyiciler.forEach((d) => d(acik));
  try {
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, acik ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}

export function ikizKameraAyarinaAbone(dinleyici: (acik: boolean) => void): () => void {
  dinleyiciler.add(dinleyici);
  return () => {
    dinleyiciler.delete(dinleyici);
  };
}

/** Yalnız testler: bellek önbelleğini ve dinleyicileri sıfırlar. */
export function ikizKameraAyariniSifirla(): void {
  onbellek = null;
  dinleyiciler.clear();
}
