// Author: mertaygn, cglrgrkn
/**
 * AĞ TANISI — "cihaz bulunamadı" dendiğinde SEBEBİ söyler.
 *
 * SAHA BİLDİRİMİ (2026-08-14, sahip): telefon ve cihaz aynı Wi-Fi'deydi, cihaz çalışıyordu,
 * mDNS doğru arayüzde yayındaydı, güvenlik duvarı açıktı — ama uygulama bağlanamıyordu. Sebep
 * MODEMDE açılmış **istemci izolasyonu** (AP Isolation) idi: cihazlar internete çıkar ama
 * birbirini göremez. Bunu bulmak ürünü yazan kişinin bir saatini aldı; sahadaki veteriner hiç
 * bulamaz — ürünü arızalı sanar.
 *
 * ⚠️ Bu modül TAHMİN ETMEZ, KANIT arar. İzolasyonun kesin bir imzası vardır:
 *
 *   cihaza İNTERNET üzerinden ulaşılıyor  +  cihazın yerel adresi telefonla AYNI alt ağda
 *   +  o yerel adrese DOĞRUDAN ulaşılamıyor
 *
 * Üçü birden doğruysa paketler modemde durduruluyor demektir; başka makul açıklaması yoktur.
 * Üçünden biri eksikse `bilinmiyor` döner — yanlış teşhis, teşhissizlikten kötüdür (kullanıcıyı
 * modem ayarlarında boşuna gezdirir).
 *
 * ⚠️ YAN ETKİSİZ: burada `discovery.checkHealth` KULLANILMAZ. O fonksiyon başarılı her yanıtta
 * `device_id` saklar ve token çeker; bir TANI sırasında kalıcı durum değiştirmek istemiyoruz.
 * Kendi salt-okur yoklamamız var.
 */
import { getStoredDeviceId } from "@/services/config";
import { uzakCihaziKimlikleCoz, type UzakCozumleme } from "@/services/deviceRegistry";
import i18n from "i18next";

const YOKLAMA_TIMEOUT_MS = 2500;
/** INC-D-22: soğuk açılış (backend 2,5–4 dk yanıtsız, DY-4) için "hazırlanıyor" iddiasının üst sınırı — kanıt bundan uzun sürerse açılış
 *  değil başka bir arıza (tünel / uzaktan erişim kapalı) → "çevrimdışı görünüyor". */
export const HAZIRLIK_AZAMI_MS = 5 * 60 * 1000;
/** INC-E-13: iki "hazırlanıyor" gözlemi arası bundan uzunsa kanıt KESİNTİSİZ değildir → saat yeniden kurulur. Tanı yalnız rehber açılınca
 *  koşar; eskiden saat süreç boyunca ilk gözlemde kalıyordu → aynı uygulama sürecinde saatler sonraki YENİ soğuk açılış hemen
 *  "Cihaz bulunamadı" diyordu (INC-D-22'nin gidermek istediği teşhis). HAZIRLIK_AZAMI_MS'den uzun: rehberi birkaç dakikada bir
 *  açan kullanıcıda kanıt kesintisiz sayılır ve tünel arızası sonsuza dek "hazırlanıyor" denmez. */
export const HAZIRLIK_BOSLUK_MS = 30 * 60 * 1000;
let _hazirlikIlk: number | null = null;
let _hazirlikSon = 0;
/** INC-E-17: her sıfırlamada artar — sıfırlamadan ÖNCE başlayıp SONRA dönen tanı saati yeniden kurmaz. */
let _hazirlikSifirlamaNesli = 0;
/** INC-E-13: "hazırlanıyor" saatini sıfırla — bağlantı KURULUNCA soğuk açılış bitmiştir, sonraki "hazırlanıyor" yeni bir açılıştır
 *  (çağıran: DevicePairingGuide, `wsConnected`). */
export function hazirlikSaatiniSifirla(): void {
  _hazirlikIlk = null;
  _hazirlikSifirlamaNesli += 1;
}

/** Tanı sonucu — her durumun AYRI bir kullanıcı eylemi vardır. */
export type AgTanisi =
  /** Modemde istemci izolasyonu (ya da telefon misafir ağında): kapat / ana ağa geç / kodla bağlan. */
  | { durum: "izolasyon"; cihazIp: string }
  /** Telefon gerçekten başka bir ağda: kod yolu ZATEN doğru cevap. */
  | { durum: "farkli_ag"; cihazIp: string }
  /** Cihaz kayıtlı ama çevrimdışı / uzaktan erişim kapalı: cihazın kendisine bakılmalı. */
  | { durum: "cihaz_kapali" }
  /** INC-D-22: cihaz AÇIK (buluta kalp atışı taze — süreç canlı) ama henüz yanıt vermiyor: soğuk açılış sürüyor, beklemek yeter. */
  | { durum: "hazirlaniyor" }
  /** Kanıt yetersiz — SUSMAK doğru davranış. */
  | { durum: "bilinmiyor" };

/** Sağlık yanıtının tanı için gereken tek alanı. */
interface Saglik {
  localIp?: string;
}

/** SALT-OKUR sağlık yoklaması (kimlik/token YAZMAZ). */
async function saglikSor(adres: string): Promise<Saglik | null> {
  try {
    const base = adres.startsWith("http") ? adres.replace(/\/$/, "") : `http://${adres}:8000`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), YOKLAMA_TIMEOUT_MS);
    const res = await fetch(`${base}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const d = await res.json();
    // Rastgele bir :8000 sunucusunu cihaz sanma (keşif merdiveniyle AYNI kesinlik kuralı).
    if (d?.service !== "PEMF-Vet") return null;
    return { localIp: d?.localIp ? String(d.localIp) : undefined };
  } catch {
    return null;
  }
}

/** Telefonun kendi Wi-Fi adresi (yoksa null). */
async function telefonIp(): Promise<string | null> {
  try {
    // @ts-ignore - opsiyonel native modül (yalnızca native platformda mevcut)
    const NetInfo = require("@react-native-community/netinfo").default;
    const st = await NetInfo.fetch();
    const ip: unknown = st?.details?.ipAddress;
    return typeof ip === "string" && ip.includes(".") ? ip : null;
  } catch {
    return null;
  }
}

/** IPv4'ün /24 alt ağı ("192.168.1.44" → "192.168.1"); biçim bozuksa null. */
export function altAg(ip: string): string | null {
  const p = String(ip || "").split(".");
  if (p.length !== 4) return null;
  if (!p.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255)) return null;
  return p.slice(0, 3).join(".");
}

export interface TaniBagimliliklari {
  kimlikOku?: () => Promise<string | null>;
  uzakCoz?: (id: string) => Promise<UzakCozumleme>;
  saglikSor?: (adres: string) => Promise<Saglik | null>;
  telefonIp?: () => Promise<string | null>;
  simdi?: () => number;
}

/**
 * Bağlanılamama sebebini KANITA dayanarak belirle.
 *
 * Sıra kasıtlı: önce cihazın internetten ayakta olduğunu doğrularız (aksi halde yerel erişimsizlik
 * "cihaz kapalı"dan ayırt edilemez), sonra alt ağları karşılaştırırız, en son yerel erişimi deneriz.
 */
export async function agTanisiYap(deps: TaniBagimliliklari = {}): Promise<AgTanisi> {
  const kimlikOku = deps.kimlikOku ?? getStoredDeviceId;
  const uzakCoz = deps.uzakCoz ?? uzakCihaziKimlikleCoz;
  const sor = deps.saglikSor ?? saglikSor;
  const benimIp = deps.telefonIp ?? telefonIp;
  const simdi = deps.simdi ?? Date.now;
  const nesil = _hazirlikSifirlamaNesli;
  const sonuc = await _tani(kimlikOku, uzakCoz, sor, benimIp);
  if (sonuc.durum !== "hazirlaniyor") {
    _hazirlikIlk = null;
    return sonuc;
  }
  // INC-E-17 (E-G4b2-R3): tanı sürerken bağlantı kuruldu (saat sıfırlandı) → bu eski gözlem saati YENİDEN KURMAZ; aksi hâlde 30 dk
  // içindeki yeni soğuk açılış, açılışı bitmiş bir önceki gözleme eklenip hemen "Cihaz bulunamadı" derdi.
  if (nesil !== _hazirlikSifirlamaNesli) return sonuc;
  // INC-D-22: aynı kanıt (taze kalp atışı + yanıtsız) kesintisiz HAZIRLIK_AZAMI_MS'yi aşarsa soğuk açılış DEĞİL → eski teşhis.
  // INC-E-13: gözlemler arası HAZIRLIK_BOSLUK_MS'yi aşan boşluk kesintiyi bozar → yeni açılış penceresi.
  const an = simdi();
  if (_hazirlikIlk === null || an - _hazirlikSon > HAZIRLIK_BOSLUK_MS) _hazirlikIlk = an;
  _hazirlikSon = an;
  return an - _hazirlikIlk > HAZIRLIK_AZAMI_MS ? { durum: "cihaz_kapali" } : sonuc;
}

async function _tani(
  kimlikOku: () => Promise<string | null>,
  uzakCoz: (id: string) => Promise<UzakCozumleme>,
  sor: (adres: string) => Promise<Saglik | null>,
  benimIp: () => Promise<string | null>,
): Promise<AgTanisi> {

  const id = await kimlikOku();
  if (!id) return { durum: "bilinmiyor" }; // hiç eşleşilmemiş → söyleyecek bir şey yok

  const c = await uzakCoz(id);
  if (c.durum === "adres_yok" || c.durum === "bayat") return { durum: "cihaz_kapali" };
  if (c.durum !== "bulundu") return { durum: "bilinmiyor" }; // "yok"/"hata" → buluta ulaşılamadı

  // (1) Cihaz internetten AYAKTA mı? Değilse yerel erişimsizlik izolasyon KANITI değildir.
  // INC-D-22 (DY-4, D:G2a K-d14): kayıt `bulundu` = kalp atışı TAZE (≤ 5 dk; bulut eşitlemesi sunucu port açmadan ÖNCE başlar) → süreç canlı
  // ama HTTP henüz hazır değil: soğuk açılışta backend 2,5–4 dk yanıtsız. "Bulunamadı / çevrimdışı" yerine "hazırlanıyor" (süre sınırı yukarıda).
  const uzak = await sor(c.url);
  if (!uzak) return { durum: "hazirlaniyor" };

  const cihazIp = uzak.localIp;
  if (!cihazIp || !altAg(cihazIp)) return { durum: "bilinmiyor" };

  // (2) Telefon cihazla AYNI alt ağda mı?
  const ip = await benimIp();
  const benimAltAg = ip ? altAg(ip) : null;
  if (!benimAltAg) return { durum: "bilinmiyor" }; // adres okunamadı → tahmin YOK
  if (benimAltAg !== altAg(cihazIp)) return { durum: "farkli_ag", cihazIp };

  // (3) Aynı alt ağdayız: yerel adres GERÇEKTEN ulaşılmaz mı?
  const yerel = await sor(`http://${cihazIp}:8000`);
  if (yerel) return { durum: "bilinmiyor" }; // ulaşılıyor → izolasyon yok, arıza başka yerde

  return { durum: "izolasyon", cihazIp };
}

/** Kullanıcıya gösterilecek metin — TEK KAYNAK. */
export function taniMesaji(t: AgTanisi): { baslik: string; metin: string } | null {
  switch (t.durum) {
    case "izolasyon":
      return {
        baslik: i18n.t("ayarlar.ag.izolasyonBaslik"),
        metin:
          i18n.t("ayarlar.ag.izolasyonMetin", { cihazIp: t.cihazIp }),
      };
    case "farkli_ag":
      return {
        baslik: i18n.t("ayarlar.ag.farkliAgBaslik"),
        metin:
          i18n.t("ayarlar.ag.farkliAgMetin"),
      };
    case "cihaz_kapali":
      return {
        baslik: i18n.t("ayarlar.ag.cevrimdisiBaslik"),
        metin:
          i18n.t("ayarlar.ag.cevrimdisiMetin"),
      };
    case "hazirlaniyor":
      return { baslik: i18n.t("ayarlar.ag.hazirlaniyorBaslik"), metin: i18n.t("ayarlar.ag.hazirlaniyorMetin") };
    default:
      return null; // bilinmiyor → SUS (yanlış teşhis, teşhissizlikten kötüdür)
  }
}
