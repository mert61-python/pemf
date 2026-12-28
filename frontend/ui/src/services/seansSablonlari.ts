// Author: mertaygn, cglrgrkn
/**
 * SHP-24 (Y554 / Y557 · R243 B:G7b) — "Kayıtlı ayarım" istemcisi (`/api/seans-sablonlari`, sunucu `api/seans_sablonu_router.py`).
 *
 * YÜKLEME ≠ BAŞLATMA: `yukle` yalnız değerleri döndürür; karta / seansa komut gitmez, sürüş kipi karta YAZILMAZ. Şablonda hasta alanı
 * yoktur (sunucu bilinmeyen alanı 422 ile reddeder). Hazır tedavi / tıbbi ad uygulamadan gelmez — adı kullanıcı verir.
 * Sunucu hatayı `{"detail": {"kod", "alan"}}` ile döner; metin arayüz kataloğunda (`kontrol.sablon.hata.*`, iki dilde eylem).
 */
import { authHeaders } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { korunanFetch } from "@/services/duzHttpKapisi";
import { eslesmeGerekli, eslesmemisYanitMi } from "@/services/eslesmeDurumu";
import { clampTherapyParams } from "@/services/therapyLimits";
import { readNumber, sessionMinutes } from "@/utils/driveInputs";

const ZAMAN_ASIMI_MS = 8000;

export interface SablonBobini {
  coil_id: number;
  frequency: number;
  duty: number;
  phase: number;
  duration_minutes: number | null;
}

export interface SablonAyari {
  frequency: number;
  duty: number;
  phase: number;
  duration_minutes: number;
  coil_ids: number[];
  bobin_parametreleri: SablonBobini[];
  unipolar: boolean[] | null;
  baslatma_turu: "" | "toplu" | "bobin";
}

export interface Sablon {
  kimlik: string;
  ad: string;
  ayar: SablonAyari;
  olusturma: string;
  son_kullanim: string | null;
  kullanim_sayisi: number;
}

const BILINEN_KODLAR = ["sinirDolu", "adKullaniliyor", "sablonYok", "yazilamadi", "okunamadi"] as const;
export type SablonHatasi = (typeof BILINEN_KODLAR)[number] | "adGecersiz" | "baglanti" | "genel";
export type SablonSonucu<T> = { tamam: true; veri: T } | { tamam: false; hata: SablonHatasi };

function hataKodu(durum: number, govde: unknown): SablonHatasi {
  const detay = (govde as { detail?: unknown } | null)?.detail;
  if (durum === 422) {
    const adda = Array.isArray(detay) && detay.some((x: { loc?: unknown[] }) => x?.loc?.[1] === "ad");
    return adda ? "adGecersiz" : "genel";
  }
  const kod = (detay as { kod?: unknown } | null | undefined)?.kod;
  return BILINEN_KODLAR.find((k) => k === kod) ?? "genel";
}

/** BG94: ekranın okuduğu alanları taşıyan kayıt — `null` ya da yarım kayıt gelince Seans ekranı "Cannot read properties of null" ile çöküyordu. */
function isSaved(x: unknown): boolean {
  const s = x as Partial<Sablon> | null | undefined;
  return typeof s?.kimlik === "string" && Array.isArray(s.ayar?.coil_ids) && Array.isArray(s.ayar.bobin_parametreleri);
}
const isSavedList = (x: unknown): boolean => Array.isArray(x) && x.every(isSaved);
const isPresent = (x: unknown): boolean => x !== undefined;

/** `alan` + `valid`: başarılı yanıtın taşıması ŞART olan alan ve biçimi — yoksa (tanıtım geçidinin genel «tamam»ı, bozuk kayıt) başarı
 *  sayılmaz, ekran çökmez. */
async function cagir<T>(yontem: "GET" | "POST" | "PUT" | "DELETE", yol: string, alan: keyof T, valid: (x: unknown) => boolean, govde?: unknown): Promise<SablonSonucu<T>> {
  const ctrl = new AbortController();
  const sure = setTimeout(() => ctrl.abort(), ZAMAN_ASIMI_MS);
  try {
    const yanit = await korunanFetch(`${serviceConfig.apiBaseUrl}/seans-sablonlari${yol}`, {
      method: yontem,
      headers: { Accept: "application/json", "Content-Type": "application/json", ...authHeaders() },
      body: govde === undefined ? undefined : JSON.stringify(govde),
      signal: ctrl.signal,
    });
    const veri: unknown = await yanit.json().catch(() => null);
    if (yanit.ok && valid((veri as T | null)?.[alan])) return { tamam: true, veri: veri as T };
    if (eslesmemisYanitMi(yanit.status, veri)) eslesmeGerekli(); // LE1: eşleştirilmemiş telefon → rehber
    return { tamam: false, hata: hataKodu(yanit.status, veri) };
  } catch {
    return { tamam: false, hata: "baglanti" }; // ağ yok / zaman aşımı / şifresiz genel adres (kapı kendi uyarısını verir)
  } finally {
    clearTimeout(sure);
  }
}

export const sablonApi = {
  listele: () => cagir<{ sablonlar: Sablon[]; azami: number }>("GET", "", "sablonlar", isSavedList),
  kaydet: (ad: string, ayar: SablonAyari) => cagir<{ sablon: Sablon }>("POST", "", "sablon", isSaved, { ad, ayar }),
  adDegistir: (kimlik: string, ad: string) => cagir<{ sablon: Sablon }>("PUT", `/${kimlik}`, "sablon", isSaved, { ad }),
  /** DA-14 (K-b62): var olan ayarın değerlerini değiştirir — ad, sıra ve kullanım sayısı korunur (eskiden sil + yeniden kaydet). */
  ayarDegistir: (kimlik: string, ayar: SablonAyari) => cagir<{ sablon: Sablon }>("PUT", `/${kimlik}`, "sablon", isSaved, { ayar }),
  sil: (kimlik: string) => cagir<{ silindi: string }>("DELETE", `/${kimlik}`, "silindi", isPresent),
  yukle: (kimlik: string) => cagir<{ sablon: Sablon }>("POST", `/${kimlik}/yukle`, "sablon", isSaved, {}),
};

/** Manuel sekmesinin giriş METİNLERİ (üst satır + bobin kartları). */
export interface KartMetinleri { freq: string; duty: string; phase: string; duration: string }
export interface ManuelGirdisi extends KartMetinleri {
  /** Seçili ve GÖRÜNÜR bobinler. */
  secili: number[];
  kartlar: Record<number, KartMetinleri>;
  /** Bobin başına sürüş kipi (kartın / kayıtlı isteğin bildirdiği); biri bilinmiyorsa null. */
  unipolar: boolean[] | null;
}
/** INC-D-75 (6): geçersiz değerin yeri — alan + bobin kartı (`null` = üst satır); ileti ikisini de ekrandaki adıyla söyler (MET-5 kuralı). */
export interface GecersizDeger { ham: string; alan: keyof KartMetinleri; bobin: number | null }
export type ToplananAyar =
  | { tamam: true; ayar: SablonAyari }
  | { tamam: false; neden: "bobinYok" }
  | ({ tamam: false; neden: "gecersiz" } & GecersizDeger);

class Gecersiz extends Error {
  constructor(readonly deger: GecersizDeger) { super(deger.ham); }
}

/**
 * Manuel sekmesinin görünen değerleri → kaydedilecek ayar. Boş alan Başlat'taki varsayılanla (100 Hz · %25 · 0°), boş kart alanı üst
 * satırla dolar; olmaz süre (BG78) kaydedilmez, faz / süre arayüz aralığına çekilir (Başlat'la aynı kural), frekans / duty SINIRLANMAZ. Kartlardan biri üst satırdan
 * farklıysa kart değerleri de yazılır ve ayar "Bobin Ayarlarıyla Başlat" içindir.
 */
export function ayariTopla(g: ManuelGirdisi): ToplananAyar {
  if (g.secili.length === 0) return { tamam: false, neden: "bobinYok" };
  const oku = (m: KartMetinleri, y: { freq: number; duty: number; phase: number; duration: number | null }, bobin: number | null) => {
    /** `null` = okunamadı: sessizce varsayılana DÖNMEZ (Başlat'la aynı okuyucular, `utils/driveInputs`). */
    const gecerli = (alan: keyof KartMetinleri, n: number | null): number => {
      if (n === null) throw new Gecersiz({ ham: m[alan], alan, bobin });
      return n;
    };
    const v = clampTherapyParams({
      freq: gecerli("freq", readNumber(m.freq, y.freq)), duty: gecerli("duty", readNumber(m.duty, y.duty)),
      phase: gecerli("phase", readNumber(m.phase, y.phase)),
      duration: gecerli("duration", m.duration.trim() === "" ? y.duration : sessionMinutes(m.duration)),
    }).values;
    return { freq: v.freq, duty: v.duty, phase: v.phase, duration: v.duration };
  };
  try {
    const ust = oku(g, { freq: 100, duty: 25, phase: 0, duration: null }, null);
    const satirlar = g.secili.map((id) => {
      const k = g.kartlar[id] ? oku(g.kartlar[id], ust, id) : ust;
      return { coil_id: id, frequency: k.freq, duty: k.duty, phase: k.phase, duration_minutes: k.duration };
    });
    const farkli = satirlar.some((s) =>
      s.frequency !== ust.freq || s.duty !== ust.duty || s.phase !== ust.phase || s.duration_minutes !== ust.duration);
    return {
      tamam: true,
      ayar: {
        frequency: ust.freq, duty: ust.duty, phase: ust.phase, duration_minutes: ust.duration, coil_ids: [...g.secili],
        bobin_parametreleri: farkli ? satirlar : [], unipolar: g.unipolar, baslatma_turu: farkli ? "bobin" : "toplu",
      },
    };
  } catch (e) {
    return { tamam: false, neden: "gecersiz", ...(e as Gecersiz).deger };
  }
}

/** Bobin listesi metni: ardışık üç ve üstü "1–7", ötekiler "1, 3, 5". */
export function bobinListesi(idler: readonly number[]): string {
  const s = [...idler].sort((a, b) => a - b);
  const ardisik = s.length > 2 && s[s.length - 1] - s[0] === s.length - 1;
  return ardisik ? `${s[0]}–${s[s.length - 1]}` : s.join(", ");
}
