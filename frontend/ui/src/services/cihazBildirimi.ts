// Author: mertaygn, cglrgrkn
/**
 * SHP-22 / BLD-K (Y554 · Y567 · istem 136 D:G6a) — TELEFON (cihaz) BİLDİRİMİ ÇEKİRDEĞİ: saf karar işlevi.
 * ==========================================================================================================
 * Sunucu, zil bildirimlerinin SEÇİLMİŞ alt kümesini (BLD-1…8 + seans bitti / kesildi / ACİL DURDUR) WS `cihaz_bildirimi` iletisiyle
 * yollar (`live_state.cihaz_bildirimi_yayinla`; aynı olay 60 sn içinde AYNI `kimlik` + `tekrar` → telefonda TEK bildirim, güncellenir).
 * Bu dosya React / React Native / expo İÇE ALMAZ: iletiyi, profili, tercihleri ve ön plan durumunu alır, gösterilecek bildirimi ya da
 * `null` döner. Gösterme `bildirimKoprusu.ts`'te (expo-notifications'ı içe alan TEK dosya), abonelik `useCihazBildirimi`'de.
 *
 * KURALLAR (BLD-K):
 *  · ev sahibi profiline (pet_owner) cihaz bildirimi GİTMEZ — yalnız BLD-10 (analiz bitti) · profil seçilmemişse (null) GİTMEZ;
 *  · kanal tercihi (Ayarlar › Bildirimler, `BildirimlerKarti`): Seans / Bilgi kapatılabilir; Güvenlik de kapatılabilir ama kart UYARIR;
 *    BLD-5 ("seansa 2 dk kaldı") ayrıca seçimli, varsayılan AÇIK;
 *  · uygulama ÖNDEYKEN yalnız Güvenlik telefona düşer (Seans / Bilgi zilde zaten görünür);
 *  · bildirimde hasta adı YOK (kilit ekranı dahil): sunucu metni adsızdır; savunma olarak bilinen hasta adları gövdeden ÇIKARILIR;
 *  · bulut push YOK (Y566): içerik yalnız mevcut yerel bağlantıdan gelir — kapı `cihazBildirimi.bulutPushYok.test.ts`.
 */

export type BildirimKanali = "guvenlik" | "seans" | "bilgi";
export const BILDIRIM_KANALLARI: readonly BildirimKanali[] = ["guvenlik", "seans", "bilgi"];

/** Sunucunun WS `cihaz_bildirimi` iletisinin `data` alanı (`live_state.cihaz_bildirimi_yayinla`). */
export interface CihazBildirimi {
  kimlik: string;
  tur: string;
  kanal: BildirimKanali;
  duzey?: string;
  mesajlar: { tr?: string; en?: string };
  tekrar?: number;
  zaman?: string;
}

export interface BildirimTercihleri {
  guvenlik: boolean;
  seans: boolean;
  bilgi: boolean;
  /** BLD-5 "seansa 2 dk kaldı" (seçimli, varsayılan AÇIK). */
  ikiDakika: boolean;
}

export const VARSAYILAN_TERCIHLER: BildirimTercihleri = { guvenlik: true, seans: true, bilgi: true, ikiDakika: true };

/**
 * BLD-9 "telefonun cihazla bağlantısı koptu" haberi — INC-D-81 (2) (Y731): 2.4.3'te KAPALI, BLD-12 (arka planda çalışan hizmet) ile 2.4.4'te
 * açılır. Neden: uygulama arkadayken JavaScript zamanlayıcıları durur → kısa kopmanın döndüğü öğrenilemez (haber iptal edilemez, yanlış
 * haber), JavaScript donuksa kopma hiç görülmez (haber gelmez). Açılırken Ayarlar › Bildirimler "Seans" satırı (`bildirim.ayar.seans`, TR + EN)
 * AYNI commit'te genişler — kapı `useBaglantiBildirimi.BLD9`.
 */
export const BAGLANTI_HABERI_ACIK: boolean = false;

/** Ev sahibine giden TEK tür (BLD-10; kaynak `ai_router`). */
export const EV_SAHIBINE_GIDEN_TURLER: ReadonlySet<string> = new Set(["BLD-10"]);

/** Dokununca açılacak ekranın adı (`useBildirimDokunma` açar; Seans · Ayarlar'da eşleşmiş cihazlar · Geçmiş'te yapay zekâ kayıtları). */
export type BildirimHedefi = "kontrol" | "eslesme" | "gecmis";
const HEDEFLER: Record<string, BildirimHedefi> = { "BLD-8": "eslesme", "BLD-10": "gecmis" };

export interface BildirimKarari {
  /** expo `identifier` — aynı kimlik aynı bildirimi DEĞİŞTİRİR (60 sn kuralı: telefonda tek bildirim). */
  identifier: string;
  kanalId: string;
  kanal: BildirimKanali;
  baslik: string;
  govde: string;
  hedef: BildirimHedefi;
}

export type Ceviri = (anahtar: string, secenek?: Record<string, unknown>) => string;

export interface KararBaglami {
  /** `useUserMode().userMode` — "pet_owner" | "veterinarian" | "researcher" | null. */
  mod: string | null | undefined;
  tercih: BildirimTercihleri;
  onPlanda: boolean;
  dil: string;
  t: Ceviri;
  /** Savunma: bilinen hasta adları (canlı hasta) — gövdede geçerse çıkarılır. */
  gizliAdlar?: readonly (string | null | undefined)[];
}

export function kanalKimligi(kanal: BildirimKanali): string {
  return `pemf-${kanal}`;
}

export function bildirimTanimlayici(kimlik: string): string {
  return `pemf-${kimlik}`;
}

/** BLD-K: bu profil cihaz bildirimi alır mı? Ev sahibi yalnız BLD-10; profil yoksa hiçbiri. */
export function cihazBildirimiAlirMi(mod: string | null | undefined, tur: string): boolean {
  if (!mod) return false;
  if (mod === "pet_owner") return EV_SAHIBINE_GIDEN_TURLER.has(tur);
  return true;
}

/** Ayarlar › Bildirimler satırı → o satırın yönettiği türlerden biri (satır, profil bu türü alıyorsa çizilir). */
const SATIR_TURU: Record<keyof BildirimTercihleri, string> = { guvenlik: "BLD-1", seans: "SEANS-BITTI", ikiDakika: "BLD-5", bilgi: "BLD-10" };

/** X-G6a-3: bu profilin alabileceği bildirimlerin tercih satırları (ev sahibi yalnız Bilgi; profil yoksa boş → bölüm hiç çizilmez). */
export function bildirimSatirlari(mod: string | null | undefined): (keyof BildirimTercihleri)[] {
  return (Object.keys(SATIR_TURU) as (keyof BildirimTercihleri)[]).filter((k) => cihazBildirimiAlirMi(mod, SATIR_TURU[k]));
}

function gecerliMi(b: unknown): b is CihazBildirimi {
  if (!b || typeof b !== "object") return false;
  const x = b as Partial<CihazBildirimi>;
  return (
    typeof x.kimlik === "string" &&
    x.kimlik.length > 0 &&
    typeof x.tur === "string" &&
    BILDIRIM_KANALLARI.includes(x.kanal as BildirimKanali) &&
    !!x.mesajlar &&
    typeof x.mesajlar === "object"
  );
}

/** Harf ya da rakam mı (Türkçe harfler dahil; Hermes'te garanti olmayan `\p{L}` düzenli ifadesi kullanılmaz). */
const sozcukKarakteri = (c: string): boolean => c !== "" && (c.toLowerCase() !== c.toUpperCase() || (c >= "0" && c <= "9"));

/** INC-D-56 (TD-1): ad yalnız BÜTÜN sözcükken çıkarılır — hastanın adı "Bobi" iken "Bobin 3 AŞIRI SICAKLIK" okunur kalmalı. */
function adlariCikar(govde: string, adlar: readonly (string | null | undefined)[] | undefined): string {
  let sonuc = govde;
  for (const ad of adlar ?? []) {
    const a = typeof ad === "string" ? ad.trim() : "";
    if (a.length < 2) continue;
    for (let i = sonuc.indexOf(a); i >= 0; i = sonuc.indexOf(a, i + 1)) {
      if (sozcukKarakteri(sonuc.charAt(i - 1)) || sozcukKarakteri(sonuc.charAt(i + a.length))) continue;
      sonuc = `${sonuc.slice(0, i)}—${sonuc.slice(i + a.length)}`;
    }
  }
  return sonuc;
}

/** Gösterilecek cihaz bildirimi ya da `null` (gösterilmez). HİÇBİR koşulda fırlatmaz. */
export function bildirimKarari(b: unknown, ctx: KararBaglami): BildirimKarari | null {
  if (!gecerliMi(b)) return null;
  if (!cihazBildirimiAlirMi(ctx.mod, b.tur)) return null;
  if (!ctx.tercih[b.kanal]) return null;
  if (b.tur === "BLD-5" && !ctx.tercih.ikiDakika) return null;
  if (ctx.onPlanda && b.kanal !== "guvenlik") return null;
  const ham = (ctx.dil === "en" ? b.mesajlar.en : b.mesajlar.tr) || b.mesajlar.tr || b.mesajlar.en || "";
  if (!ham.trim()) return null;
  let govde = adlariCikar(ham, ctx.gizliAdlar);
  const tekrar = Number(b.tekrar);
  if (Number.isFinite(tekrar) && tekrar > 1) govde = `${govde} ${ctx.t("bildirim.tekrar", { sayi: tekrar })}`;
  return {
    identifier: bildirimTanimlayici(b.kimlik),
    kanalId: kanalKimligi(b.kanal),
    kanal: b.kanal,
    baslik: ctx.t(`bildirim.kanal.${b.kanal}`),
    govde,
    hedef: HEDEFLER[b.tur] ?? "kontrol",
  };
}
