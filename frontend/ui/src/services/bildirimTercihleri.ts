// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / BLD-K (D:G6a) — cihaz bildirimi kanal tercihleri (Ayarlar › Bildirimler kartı `BildirimlerKarti` yazar, `useCihazBildirimi`
 * okur). Yerel (cihazda) saklanır; sunucuya / buluta GİTMEZ. Bozuk / eksik kayıt → varsayılan (haberler AÇIK, `arkaPlan` KAPALI). HİÇBİR işlev
 * fırlatmaz.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { VARSAYILAN_TERCIHLER, type BildirimTercihleri } from "@/services/cihazBildirimi";

export const TERCIH_ANAHTARI = "pemf.bildirim.tercihler";

type Dinleyici = (t: BildirimTercihleri) => void;
const _dinleyiciler = new Set<Dinleyici>();

function _duzelt(ham: unknown): BildirimTercihleri {
  const t = { ...VARSAYILAN_TERCIHLER };
  if (ham && typeof ham === "object") {
    for (const k of Object.keys(t) as (keyof BildirimTercihleri)[]) {
      const v = (ham as Record<string, unknown>)[k];
      if (typeof v === "boolean") t[k] = v;
    }
  }
  return t;
}

export async function tercihleriOku(): Promise<BildirimTercihleri> {
  try {
    const ham = await AsyncStorage.getItem(TERCIH_ANAHTARI);
    return _duzelt(ham ? JSON.parse(ham) : null);
  } catch {
    return { ...VARSAYILAN_TERCIHLER };
  }
}

export async function tercihleriYaz(t: BildirimTercihleri): Promise<boolean> {
  const temiz = _duzelt(t);
  for (const d of [..._dinleyiciler]) {
    try {
      d(temiz);
    } catch {
      /* bir dinleyicinin hatası ötekileri bozmaz */
    }
  }
  try {
    await AsyncStorage.setItem(TERCIH_ANAHTARI, JSON.stringify(temiz));
    return true;
  } catch {
    return false;
  }
}

/** Tercih değişince haber verir (açık kanca yeniden okumadan uygular); dönen işlev dinlemeyi bırakır. */
export function tercihDinle(d: Dinleyici): () => void {
  _dinleyiciler.add(d);
  return () => {
    _dinleyiciler.delete(d);
  };
}
