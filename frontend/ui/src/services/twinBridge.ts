// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) A4 — DİJİTAL İKİZ KÖPRÜSÜ (sözleşme v1, `DENETIM\GELISTIRICI-MODULLERI\ikiz-sozlesmesi-v1.md`): Simülasyon sekmesi gömülü
 * sayfaya (web iframe / mobil WebView) SALT OKUR veri gönderir.
 * =====================================================================================================================================
 * Uygulama → ikiz (veri HER ZAMAN JSON METNİ):
 *   `pemf.ikiz.durum` (2 Hz): cihaz bağlı mı · ACİL DURDUR mandalı · 7 bobin (aktif / frekans / duty % / faz / sürüş kipi / ölçülen alan) ·
 *     sensör (MLX) ölçümü · seans türü + süresi. HASTA BİLGİSİ YOK. `durdurmaTeyidi`: durdurma doğrulanmadı (`yok`), yanıtı bekleniyor
 *     (`bekleniyor`) ya da sorun yok (null) — sunucu bobinleri yanıttan önce de `running:false` yayınlar, o "durdu" kanıtı değildir.
 *   `pemf.ikiz.alan` (1 Hz, YALNIZ ikiz `pemf.ikiz.hazir` dedikten sonra — DEMA demez, sunucu hesabı hiç başlamaz): sunucunun kalibre
 *     alan haritası (`alan_haritasi` sürüm 1) aynen — "model tahmini" bayrağı dahil.
 * İkiz → uygulama: YALNIZ `pemf.ikiz.hazir`. Başka her ileti yok sayılır; köprüde KOMUT YOLU YOKTUR (ikiz cihaza komut gönderemez).
 */
import type { AlanHaritasiVerisi } from "@/services/fieldMap";
import { alanGosterilebilir } from "@/utils/fieldRead";
import { stmBobiniMi, tumSlotIdleri } from "@/services/coilVisibility";
import { awaitingStopProof, estopTeyitsizMi } from "@/services/estopReasons";
import type { DashboardSnapshot } from "@/types/domain";

export const IKIZ_SURUM = 1;
/** `pemf.ikiz.durum` aralığı (2 Hz — PLAN §1.2 "saniyede 2–5"). */
export const DURUM_ARALIK_MS = 500;
/** Bobin çalışırken sunucu saniyede iki kez veri yollar; bundan eski veri "şu anki durum" diye gönderilmez. */
export const VERI_OMRU_MS = 5000;

type Bobin = {
  id?: number;
  running?: boolean;
  frequencyHz?: number;
  dutyCycle?: number;
  phase?: number;
  unipolar?: boolean | null;
  magneticMt?: number;
  measuredFields?: string[];
  alanDogrulanamadi?: boolean;
};
type Anlik = {
  stm?: string;
  estopMandali?: { aktif?: boolean } | null;
  coils?: Bobin[];
  activeTreatment?: {
    isActive?: boolean;
    mode?: string;
    durationSec?: number;
    elapsedSec?: number;
    baslangicEpoch?: number | null;
    sureIsliyor?: boolean | null;
  } | null;
} | null;

const sayi = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** R4-A.3 (2.4.1 R4 mercek A · istem 120 R2): `activeTreatment`in İSTEMCİ saatinde geliş anı (sn) — görünmez damga (WeakMap: nesne
 *  eşitliğini, yayılımı ve karşılaştırmaları değiştirmez). `LiveDataContext` sunucudan gelen her `activeTreatment`i damgalar. */
const gelisAnlari = new WeakMap<object, number>();
export function gelisDamgala(o: unknown, an: number = Date.now() / 1000): void {
  if (o !== null && typeof o === "object") gelisAnlari.set(o, an);
}

/** Geçen süre (sn, 0 … seans süresi). R4-A.3: damgalı `activeTreatment`te SUNUCUNUN kendi monotonik saatiyle hesapladığı `elapsedSec` +
 *  gelişten bu yana İSTEMCİ saatiyle geçen (iki istemci okuması → istemci ↔ cihaz saat farkı sadeleşir; eskiden cihaz duvar saati
 *  `baslangicEpoch` − istemci saati: telefon / tablet saati kayıksa hep kayık). Damgasız (yedek): S-DI.13 `baslangicEpoch`, o da yoksa
 *  `elapsedSec` (eski sunucu). */
export function gecenSn(at: NonNullable<NonNullable<Anlik>["activeTreatment"]>, zaman: number): number | null {
  const sure = sayi(at.durationSec);
  const sinirla = (g: number) => (sure !== null && sure > 0 ? Math.min(g, sure) : g);
  const sunucu = sayi(at.elapsedSec);
  // BG60 · Y776: AI Pro duraklarken süre durur — gelişten / başlangıçtan bu yana geçen eklenmez.
  if (at.sureIsliyor === false && sunucu !== null) return sinirla(Math.max(0, Math.floor(sunucu)));
  const gelis = gelisAnlari.get(at);
  if (sunucu !== null && gelis !== undefined) return sinirla(Math.max(0, Math.floor(sunucu + Math.max(0, zaman - gelis))));
  const bas = sayi(at.baslangicEpoch);
  if (bas === null) return sunucu;
  return sinirla(Math.max(0, Math.floor(zaman - bas)));
}

/** Bobin alanı GERÇEKTEN ölçülüyor mu (yalnız `measuredFields`'te bildirilen ve kazancı doğrulanmış MLX). */
function olculenMt(c: Bobin): number | null {
  if (c.alanDogrulanamadi || !Array.isArray(c.measuredFields) || !alanGosterilebilir(c, "magneticMt")) return null;
  return sayi(c.magneticMt);
}

/** `teyitsiz`: anlık görüntüde olmayan teyitsizlik (bu cihazdaki basış doğrulanamadı / yanıt beklenen sürede gelmedi). */
export function durumIletisi(anlik: unknown, zaman: number = Date.now() / 1000, teyitsiz = false): Record<string, unknown> {
  const snapshot = anlik as Anlik;
  const stop = (anlik ?? {}) as Partial<DashboardSnapshot>;
  const coils = Array.isArray(snapshot?.coils) ? snapshot!.coils! : [];
  const bobinler = tumSlotIdleri()
    .filter(stmBobiniMi) // bobin sayısı TEK KAYNAK (D5.42) — slot 8 ESP'dir
    .map((b) => {
    const c = coils.find((x) => Number(x?.id) === b) ?? {};
    return {
      bobin: b,
      aktif: c.running === true,
      frekansHz: sayi(c.frequencyHz),
      dutyYuzde: sayi(c.dutyCycle),
      fazDerece: sayi(c.phase),
      surusKipi: c.unipolar === true ? "tek" : c.unipolar === false ? "cift" : null,
      olculenMt: olculenMt(c),
    };
  });
  let olculen: { mT: number; bobin: number } | null = null;
  for (const b of bobinler) if (b.olculenMt !== null && (olculen === null || b.olculenMt > olculen.mT)) olculen = { mT: b.olculenMt, bobin: b.bobin };
  const at = snapshot?.activeTreatment;
  return {
    tur: "pemf.ikiz.durum",
    surum: IKIZ_SURUM,
    zaman,
    cihazBagli: snapshot?.stm === "online",
    acilDurdur: snapshot?.estopMandali?.aktif === true,
    durdurmaTeyidi: teyitsiz || estopTeyitsizMi(stop) ? "yok" : awaitingStopProof(stop) ? "bekleniyor" : null,
    bobinler,
    olculenAlan: olculen,
    seans: at?.isActive ? { tur: String(at.mode ?? ""), sureSn: sayi(at.durationSec), gecenSn: gecenSn(at, zaman) } : null,
  };
}

export function alanIletisi(veri: AlanHaritasiVerisi): Record<string, unknown> {
  return { ...veri, tur: "pemf.ikiz.alan", surum: IKIZ_SURUM, haritaSurumu: veri.surum };
}

/** Gömülü sayfadan gelen ileti: YALNIZ `pemf.ikiz.hazir` tanınır (JSON metni ya da nesne); gerisi null. */
export function hazirMi(veri: unknown): boolean {
  return hazirBilgisi(veri) !== null;
}

// ─── DI2 (istem 98 · Y436) — SÖZLEŞME v2 (`ikiz-sozlesmesi-v2.md`): ikiz `hazir`'da `surum: 2` (+ `yetenekler`) derse sunucunun v2
// gövdeleri (`field/twin_data.py`) BEYAZ LİSTEYLE kopyalanıp `surum: 2` ile gönderilir. `durum` / `alan` v1 biçiminde (`surum: 1`) AYNEN.
export const IKIZ_V2 = 2;
export const V2_YETENEKLERI = ["geometri", "sensor", "hedef", "arsiv", "kamera"] as const;
export type IkizYetenegi = (typeof V2_YETENEKLERI)[number];
/** Sözleşme v2 §1: `yetenekler` yoksa kamera HARİÇ dördü (kamera her zaman açıkça istenir). */
const VARSAYILAN_YETENEKLER: IkizYetenegi[] = ["geometri", "sensor", "hedef", "arsiv"];
export type HazirBilgisi = { surum: number; yetenekler: IkizYetenegi[] };

type Nesne = Record<string, unknown>;
const nesneMi = (v: unknown): v is Nesne => !!v && typeof v === "object" && !Array.isArray(v);

function coz(veri: unknown): Nesne | null {
  if (typeof veri !== "string") return nesneMi(veri) ? veri : null;
  try {
    const o: unknown = JSON.parse(veri);
    return nesneMi(o) ? o : null;
  } catch {
    return null;
  }
}

/** `pemf.ikiz.hazir` → {surum, yetenekler}; başka ileti null. v1 ikiz (`surum` yok / 1) → surum 1, yetenek yok (yalnız durum + alan). */
export function hazirBilgisi(veri: unknown): HazirBilgisi | null {
  const o = coz(veri);
  if (!o || o.tur !== "pemf.ikiz.hazir") return null;
  const surum = typeof o.surum === "number" && Number.isFinite(o.surum) ? Math.floor(o.surum) : 1;
  if (surum < IKIZ_V2) return { surum: 1, yetenekler: [] };
  const yetenekler = Array.isArray(o.yetenekler)
    ? V2_YETENEKLERI.filter((y) => (o.yetenekler as unknown[]).includes(y))
    : [...VARSAYILAN_YETENEKLER];
  return { surum, yetenekler };
}

/** Beyaz liste: yalnız `alanlar` (iç içe kurallarla); sözleşmede olmayan alan GEÇMEZ. */
type Kural = readonly (string | readonly [string, Kural | "dizi", Kural?])[];
function sec(o: unknown, kural: Kural): Nesne | null {
  if (!nesneMi(o)) return null;
  const out: Nesne = {};
  for (const k of kural) {
    if (typeof k === "string") {
      if (k in o) out[k] = o[k];
      continue;
    }
    const [ad, alt, ogeKurali] = k;
    if (!(ad in o)) continue;
    const v = o[ad];
    out[ad] = alt === "dizi" ? (Array.isArray(v) ? v.map((x) => sec(x, ogeKurali as Kural)) : null) : sec(v, alt);
  }
  return out;
}

const GEOMETRI: Kural = [
  "durum", "kalibrasyon", "kaynakTarihi",
  ["cerceve", ["ad", "birim", "eksenler", "camIc", "tabanY"]],
  ["bobinler", "dizi", ["bobin", "merkez", "normal", "yaricapMm", "kalinlikMm", "kaynak", "dogrulandi", "cetvelFarkMm"]],
  ["alanIzgarasi", ["cerceve", "kok", "adim", "boyut"]],
];
const SENSOR: Kural = [
  ["sensorler", "dizi", ["kanal", "bobin", "bMt", "eksenler", "sensorYonu", "konumMm", "modelMt", "doygun", "pencereMs"]],
  ["bobinAkimlari", "dizi", ["bobin", "tepeA", "doygun"]],
];
const HEDEF: Kural = [
  "kaynak", "hedefTuru",
  ["hedefler", "dizi", ["tur", "konumMm", "yaricapMm"]],
  ["plan", ["durum", "frekansHz", ["bobinler", "dizi", ["bobin", "dutyYuzde", "fazDerece"]], "tahminiMt"]],
  ["seans", ["tur", "sureSn", "gecenSn"]],
];
const ARSIV: Kural = [
  "arsivSurumu", "olusturma",
  ["kaynaklar", "dizi", ["kimlik", "tarih", "aciklama", "olcer", "cerceve"]],
  ["noktalar", "dizi", ["kaynak", "tarih", "frekansHz", "dutyYuzde", "fazDerece", "kipMaskesi", "konumMm", "bMt", "eksenler", "n"]],
  ["akimEgrisi", "dizi", ["bobin", "dutyYuzde", "tepeA", "kaynak"]],
];

function v2Iletisi(tur: string, kural: Kural, veri: unknown, zaman?: number): Record<string, unknown> {
  const o = nesneMi(veri) ? veri : {};
  return { ...sec(o, kural), tur, surum: IKIZ_V2, zaman: sayi(o.zaman) ?? zaman ?? Date.now() / 1000 };
}

/** Sunucu WS türü → (ikiz yeteneği, ileti yapıcı). Tanınmayan tür null. */
export const V2_SUNUCU_TURLERI: Record<string, { yetenek: IkizYetenegi; yap: (veri: unknown) => Record<string, unknown> }> = {
  ikiz_geometri: { yetenek: "geometri", yap: (v) => v2Iletisi("pemf.ikiz.geometri", GEOMETRI, v) },
  ikiz_sensor: { yetenek: "sensor", yap: (v) => v2Iletisi("pemf.ikiz.sensor", SENSOR, v) },
  ikiz_hedef: { yetenek: "hedef", yap: (v) => v2Iletisi("pemf.ikiz.hedef", HEDEF, v) },
};

export function arsivIletisi(veri: unknown, zaman: number = Date.now() / 1000): Record<string, unknown> {
  return v2Iletisi("pemf.ikiz.arsiv", ARSIV, veri, zaman);
}

// DI3 (istem 98 · Y436 "ayarla açılan") — sözleşme v2 §9 `pemf.ikiz.kamera`: sunucunun kimlikli `GET /api/ikiz/kamera/kare` gövdesi BEYAZ
// LİSTEYLE (durum · kare · duzeltilmis · poz). Kare yalnız bellekte geçer (kayıt yok).
const KAMERA: Kural = [
  "durum",
  ["kare", ["bicim", "veri", "genislik", "yukseklik", "yasMs"]],
  "duzeltilmis",
  ["poz", ["kalibrasyon", "konumMm", "R", ["ic", ["fx", "fy", "cx", "cy"]]]],
];
export function kameraIletisi(veri: unknown): Record<string, unknown> {
  return v2Iletisi("pemf.ikiz.kamera", KAMERA, veri);
}
/** Sunucu gövdesinin `durum`u (bilinmeyen / gövde yok → "hata"). */
export function kameraDurumu(veri: unknown): string {
  return nesneMi(veri) && typeof veri.durum === "string" ? veri.durum : "hata";
}

/** İkiz paketi keşfi (DI2): `GET <taban>/ikiz/ikiz-paketi.json` (kimliksiz statik) 200 + geçerli bildirim → true; 404 / ağ hatası / zaman
 *  aşımı / bozuk → false (Simülasyon sekmesi DEMA'yı açar). */
/**
 * R4-A.2 (2.4.1 R4 mercek A · istem 120 R2 · 2.4.2) — WEB KANALI: uygulama → ikiz iletileri YALNIZ el sıkışan belgeye devredilen
 * `MessageChannel` portundan gider. İkizin İLK `pemf.ikiz.hazir`ına yanıt olarak çerçeveye BİR KEZ `pemf.ikiz.kanal` + port (aktarım)
 * gönderilir; ikiz sonraki bütün iletileri (`durum`, `alan`, v2 türleri, `kamera`) `e.ports[0]`'dan alır. Gezinen yeni belge portu hiç
 * almaz (`load`'u askıda tutsa da) → "*" hedefli yayın kalmadı. Yerel uygulama (WebView) port taşımaz: orada ikiz kökü dışına gezinme
 * engellenir. İkiz → uygulama yönü (`hazir`) DEĞİŞMEDİ.
 */
export const KANAL_TURU = "pemf.ikiz.kanal";
export function kanalIletisi(): Record<string, unknown> {
  return { tur: KANAL_TURU, surum: IKIZ_V2 };
}

export const IKIZ_KESIF_ZAMAN_ASIMI_MS = 5000;
export async function ikizPaketiVarMi(taban: string): Promise<boolean> {
  const ctrl = new AbortController();
  const zamanlayici = setTimeout(() => ctrl.abort(), IKIZ_KESIF_ZAMAN_ASIMI_MS);
  try {
    const r = await fetch(`${taban}/ikiz/ikiz-paketi.json`, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) return false;
    const o: unknown = await r.json();
    return nesneMi(o) && typeof o.surum === "string" && nesneMi(o.dosyalar);
  } catch {
    return false;
  } finally {
    clearTimeout(zamanlayici);
  }
}
