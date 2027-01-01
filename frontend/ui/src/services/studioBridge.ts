// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sayfasının (PEMF / DEMA Studio, `frontend/dema-simulator`) uygulamadan isteyebildiği işler.
 *
 * Sayfa yalıtılmıştır: sunucuya, depoya ve kimlik anahtarına erişemez. Uygulama yalnız BURADA adı geçen iletileri tanır, gerisi yok sayılır.
 * Hesap istekleri sabit yollara gider; sayfadan gelen tek değişkenler sınırı denetlenmiş ölçüler (tek bobinli Elmer hesabının dört ölçüsü, ölçülü
 * kedinin biçimi) ve biçimi denetlenmiş hesap kimliğidir.
 * CİHAZA KOMUT TAŞIYAN İLETİ YOKTUR ve eklenmez: tablodaki yolların hepsi `/simulation/` ile başlar (kapı: `studioBridge.test.ts`).
 */

/** Sayfada kalan dış adresler; `frontend/dema-simulator/src/links.json` ile aynı (kapı: `studioBridge.test.ts`). */
export const STUDIO_LINKS: Record<string, string> = {
  "3d-anatomy-studios": "https://3danatomystudios.com/portfolio/digital-rendering-of-a-complete-cat-skeleton/",
  morphosource: "https://www.morphosource.org/concern/media/000360846?locale=en",
  "slicer-dicom": "https://slicer.readthedocs.io/en/latest/user_guide/modules/dicom.html",
  embodi3d: "https://www.embodi3d.com/files/file/67709-abdomen-soft-tissue/",
  "sparc-catspine3": "https://discover.pennsieve.io/datasets/482",
  "cc-by-4": "https://creativecommons.org/licenses/by/4.0/",
};

/** Sayfanın bu cihazda sakladığı iki kayıt (son çalışmalar, bulmacanın günlük sonucu), hesap başına ayrı (`useStudioBridge`). Başka anahtar yazılamaz. */
export const STUDIO_KEYS = ["pemf-recent-v2", "pemf-puzzle-v1"] as const;
export type StudioKey = (typeof STUDIO_KEYS)[number];
/** Android'in yerel deposu tek satırda 2 MB'tan büyüğünü geri okuyamaz. */
export const STORED_LIMIT = 1_000_000;
const FILE_LIMIT = 40_000_000;
const PAGE_LIMIT = 12000;

export type CatSize = { length: number; height: number; width?: number; coil: "reference" | "ring-200" };
/** Ölçüsü yazılan kedi: standart kediye göre boy, yükseklik, genişlik oranı ve iki yatış yerindeki kayma (mm). Sınırlar sunucununkiyle aynıdır
 *  (`simulation/own_cat.py`). */
export type CatShape = { scale: number[]; shift: number[] };
export type StudioFile = { name: string; mime: string; base64: boolean; data: string };
export type ElmerCall = { method: "GET" | "POST" | "DELETE"; path: string; body?: CatSize | CatShape };
/** Sayfanın bir bölümü, sayfa başından nokta (dp) olarak. */
export type PagePart = { top: number; height: number };
export type StudioRequest =
  | { kind: "elmer"; no: number; call: ElmerCall }
  | { kind: "file"; no: number; file: StudioFile }
  | { kind: "read"; no: number }
  | { kind: "write"; key: StudioKey; value: string }
  | { kind: "link"; id: string }
  | { kind: "hold"; held: boolean }
  | { kind: "page"; height: number; toTop: boolean; show: PagePart | null }
  /** Sayfa kendi ana sayfasında değil: geri tuşu önce onu oraya götürür (`STUDIO_BACK`). */
  | { kind: "place"; inner: boolean }
  /** Tanınan işin sınır dışı ölçüsü ya da bozuk dosyası: sayfa yanıt bekler, iş yapılmaz. */
  | { kind: "refused"; no: number; why: "size" | "shape" | "file" };

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const within = (v: unknown, low: number, high: number): v is number => typeof v === "number" && v >= low && v <= high;

export function catSize(raw: unknown): CatSize | null {
  if (!isObject(raw) || !within(raw.length, 150, 600) || !within(raw.height, 60, 300)) return null;
  if (raw.coil !== "reference" && raw.coil !== "ring-200") return null;
  const size: CatSize = { length: raw.length, height: raw.height, coil: raw.coil };
  if (raw.width === undefined || raw.width === null) return size;
  return within(raw.width, 50, 300) ? { ...size, width: raw.width } : null;
}

const SCALE_LIMITS = [[0.5, 1.4], [0.4, 1.9], [0.4, 1.9]] as const;
const SHIFT_LIMITS = [[-150, 150], [-150, 150]] as const;
const list = (raw: unknown, limits: readonly (readonly [number, number])[]): number[] | null =>
  Array.isArray(raw) && raw.length === limits.length && raw.every((v, i) => within(v, limits[i][0], limits[i][1])) ? raw.map(Number) : null;
export function catShape(raw: unknown): CatShape | null {
  if (!isObject(raw)) return null;
  const scale = list(raw.scale, SCALE_LIMITS), shift = list(raw.shift, SHIFT_LIMITS);
  return scale && shift ? { scale, shift } : null;
}

const ELMER = "/simulation/elmer";
const RUNS = "/simulation/cat-runs";
const OWN_RUNS = "/simulation/own-cat-runs";
const PLAIN_CALLS: Record<string, ElmerCall> = {
  durum: { method: "GET", path: ELMER },
  indir: { method: "POST", path: `${ELMER}/download` },
  indirmeIptal: { method: "DELETE", path: `${ELMER}/download` },
  kaldir: { method: "DELETE", path: ELMER },
};
const RUN_CALLS: Record<string, (id: string) => ElmerCall> = {
  hesap: (id) => ({ method: "GET", path: `${RUNS}/${id}` }),
  sonuc: (id) => ({ method: "GET", path: `${RUNS}/${id}/result` }),
  hesapIptal: (id) => ({ method: "DELETE", path: `${RUNS}/${id}` }),
};

function elmerRequest(no: number, o: Fields): StudioRequest | null {
  const job = String(o.is);
  if (Object.hasOwn(PLAIN_CALLS, job)) return { kind: "elmer", no, call: PLAIN_CALLS[job] };
  if (Object.hasOwn(RUN_CALLS, job)) return /^[0-9a-f]{32}$/.test(String(o.id)) ? { kind: "elmer", no, call: RUN_CALLS[job](String(o.id)) } : null;
  if (job !== "hesapla" && job !== "hesaplaKedi") return null;
  const body = job === "hesapla" ? catSize(o.olcu) : catShape(o.bicim);
  return body ? { kind: "elmer", no, call: { method: "POST", path: job === "hesapla" ? RUNS : OWN_RUNS, body } } : { kind: "refused", no, why: job === "hesapla" ? "size" : "shape" };
}

const EXTENSIONS: Record<string, string> = { "image/png": ".png", "text/csv": ".csv", "application/json": ".json" };

/** Dosya adında yol ayracı, sürücü adı ya da denetim karakteri kalmaz; uzantı dosyanın türüne aittir. */
export function studioFile(o: Fields): StudioFile | null {
  const { ad, mime, kodlama, veri } = o;
  if (typeof ad !== "string" || typeof mime !== "string" || typeof veri !== "string" || veri.length > FILE_LIMIT) return null;
  const extension = Object.hasOwn(EXTENSIONS, mime) ? EXTENSIONS[mime] : null;
  if (!extension || (kodlama !== "metin" && kodlama !== "base64")) return null;
  const clean = ad.replace(/[\\/:*?"<>|%#\s\u0000-\u001f]+/g, "_").replace(/^[._]+/, "").slice(-120);
  const name = clean.toLowerCase().endsWith(extension) ? clean : `${clean || "pemf-dema-studio"}${extension}`;
  return { name, mime, base64: kodlama === "base64", data: veri };
}

/** Sayfadan gelen ileti (JSON metni) → yapılacak iş; tanınmayan ya da bozuk ileti `null`. */
export function studioRequest(text: unknown): StudioRequest | null {
  let o: unknown;
  try {
    o = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!isObject(o)) return null;
  const no = Number.isSafeInteger(o.no) && Number(o.no) > 0 ? Number(o.no) : null;
  switch (o.tur) {
    case "pemf.studio.elmer":
      return no === null ? null : elmerRequest(no, o);
    case "pemf.studio.dosya": {
      if (no === null) return null;
      const file = studioFile(o);
      return file ? { kind: "file", no, file } : { kind: "refused", no, why: "file" };
    }
    case "pemf.studio.depo": {
      if (o.is === "oku") return no === null ? null : { kind: "read", no };
      const key = STUDIO_KEYS.find((k) => k === o.anahtar);
      return o.is === "yaz" && key && typeof o.deger === "string" && o.deger.length <= STORED_LIMIT ? { kind: "write", key, value: o.deger } : null;
    }
    case "pemf.studio.baglanti":
      return Object.hasOwn(STUDIO_LINKS, String(o.kimlik)) ? { kind: "link", id: String(o.kimlik) } : null;
    case "pemf.studio.dokunus":
      return { kind: "hold", held: o.tut === true };
    case "pemf.studio.sayfa":
      if (!within(o.yukseklik, 240, PAGE_LIMIT)) return null;
      return { kind: "page", height: o.yukseklik, toTop: o.basa === true, show: within(o.yer, 0, PAGE_LIMIT) && within(o.boy, 0, PAGE_LIMIT) ? { top: o.yer, height: o.boy } : null };
    case "pemf.studio.konum":
      return { kind: "place", inner: o.ic === true };
    default:
      return null;
  }
}

/** Uygulama → sayfa: geri tuşuna basıldı (açık kayıt penceresini, voksel bölümünü kapatır ya da ana sayfaya döner). */
export const STUDIO_BACK = JSON.stringify({ tur: "pemf.studio.geri" });
export const studioReply = (no: number, value: unknown): string => JSON.stringify({ tur: "pemf.studio.yanit", no, tamam: true, veri: value });
export const studioRefusal = (no: number, code: string, message: string): string =>
  JSON.stringify({ tur: "pemf.studio.yanit", no, tamam: false, kod: code, ileti: message });
