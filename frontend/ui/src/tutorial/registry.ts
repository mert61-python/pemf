// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — öğretici KAYDI ve BÖLÜM DEFTERİ.
 *
 * "Görüldü" bilgisi cihazda PROFİL BAŞINA tutulur (senaryo §1 şart 6) — bu profil HATIRLAMA DEĞİLDİR: profil yine her açılışta sorulur
 * (sahip 07-07; `UserModeProvider` diske yazmaz). Kayıtta yalnız öğreticiye ait üç bilgi: görülen bölümler, kaldığı yer ("kaldığı yerden
 * sürer"), ilk açılış önerisinin kapatıldığı. Okunamazsa / bozuksa boş kayıt (en kötü öneri bir kez daha görünür — engel değil).
 *
 * BÖLÜM DEFTERİ: bölümler profil × cihaz başına kayıtlı VERİ (`Bolum`). G8.1 motoru kurar, defter BOŞ başlar; veteriner bölümleri
 * (V1–V7 bilgisayar, VT1–VT4 telefon) A:G8.2, araştırma + ev sahibi + Gösterim kipi B:G8.3 kendi dosyalarından `bolumKaydet` ile ekler.
 * Defter boşken ilk açılış önerisi ÇIKMAZ (oynatılacak bölüm yok).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { UserMode } from "@/context/UserModeContext";
import type { Bolum, Cihaz } from "@/tutorial/engine";

export const OGRETICI_KAYIT_ONEKI = "@pemf_ogretici:";

export interface OgreticiKaydi {
  goruldu: string[];
  kaldigi: { bolum: string; adim: number } | null;
  oneriKapandi: boolean;
}

export const BOS_KAYIT: OgreticiKaydi = { goruldu: [], kaldigi: null, oneriKapandi: false };

function dogrula(x: unknown): OgreticiKaydi {
  const o = (x && typeof x === "object" ? x : {}) as Partial<OgreticiKaydi>;
  const k = o.kaldigi;
  return {
    goruldu: Array.isArray(o.goruldu) ? o.goruldu.filter((g): g is string => typeof g === "string") : [],
    kaldigi: k && typeof k.bolum === "string" && typeof k.adim === "number" ? { bolum: k.bolum, adim: k.adim } : null,
    oneriKapandi: o.oneriKapandi === true,
  };
}

export async function kaydiOku(profil: UserMode): Promise<OgreticiKaydi> {
  try {
    const ham = await AsyncStorage.getItem(OGRETICI_KAYIT_ONEKI + profil);
    return ham ? dogrula(JSON.parse(ham)) : BOS_KAYIT;
  } catch {
    return BOS_KAYIT;
  }
}

export async function kaydiYaz(profil: UserMode, k: OgreticiKaydi): Promise<void> {
  try {
    await AsyncStorage.setItem(OGRETICI_KAYIT_ONEKI + profil, JSON.stringify(k));
  } catch {
    /* yazılamazsa öneri bir kez daha görünür — engel değil */
  }
}

/** Bölüm sonucu kayda işlenir: bitti / atlandı → görüldü + kaldığı yer silinir; çıkıldı → kaldığı yer tutulur. */
export function sonucuIsle(k: OgreticiKaydi, bolum: string, son: "bitti" | "atlandi" | "cikildi", adim: number): OgreticiKaydi {
  if (son === "cikildi") return { ...k, kaldigi: { bolum, adim } };
  return { ...k, goruldu: k.goruldu.includes(bolum) ? k.goruldu : [...k.goruldu, bolum], kaldigi: null };
}

type DefterAnahtari = `${UserMode}:${Cihaz}`;
const defter = new Map<DefterAnahtari, Bolum[]>();

/** Bölüm ekle (profil × cihaz). Aynı kimlik yeniden eklenirse yerine geçer. */
export function bolumKaydet(profil: UserMode, cihaz: Cihaz, bolum: Bolum): void {
  const a: DefterAnahtari = `${profil}:${cihaz}`;
  const liste = (defter.get(a) ?? []).filter((b) => b.id !== bolum.id);
  defter.set(a, [...liste, bolum]);
}

/** Kayıtlı bütün bölümler (kurulum koşuluna bakmadan). */
export const kayitliBolumler = (profil: UserMode, cihaz: Cihaz): Bolum[] => defter.get(`${profil}:${cihaz}`) ?? [];

/** Şu an oynatılabilen bölümler: koşulu tutmayan (öğeleri bu kurulumda olmayan) bölüm listelenmez. */
export function bolumler(profil: UserMode | null, cihaz: Cihaz): Bolum[] {
  return profil ? kayitliBolumler(profil, cihaz).filter((b) => b.kosul?.() !== false) : [];
}

/** Yalnız TEST: defteri boşalt. */
export function defteriBosalt(): void {
  defter.clear();
}
