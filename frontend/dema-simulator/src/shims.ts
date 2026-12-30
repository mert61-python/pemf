/**
 * Yalıtılmış sayfada çalışmayan tarayıcı işlevlerinin yerine geçenler. Hocanın betikleri değişmeden bunları kullanır:
 * `fetch("api/…")` → pakete konan JSON · `localStorage` → bellek + uygulamanın sakladığı kopya · `Worker` → blob işçi ·
 * pano → `execCommand` · resim → CORS kipinde (WebGL dokusu olabilsin) · `tr-TR` sayı biçimi → sayfa dili.
 */
const DATA: Record<string, string> = {
  'api/cabinet': 'data/cabinet.json',
  'api/cat-model': 'data/cat-sphinx.json',
  'api/geometry': 'data/geometry.json',
  'api/reference': 'data/reference.json',
};
/** Studio'nun kendi durumu: web / paylaşılan sunucu değil; Elmer'in durumunu uygulama ayrıca yazar (`elmer.ts`). */
const STATUS = { solver: false, web: false, shared: false };

export function studioFetch(original: typeof fetch, base: string): typeof fetch {
  return (input, init) => {
    const path = typeof input === 'string' ? input : '';
    if (path === 'api/status') return Promise.resolve(new Response(JSON.stringify(STATUS)));
    if (/^\/?(api|ws)\b/.test(path) && !DATA[path]) return Promise.reject(new TypeError(`Studio: ${path}`));
    return original(path ? new URL(DATA[path] ?? path, base).href : input, init);
  };
}

export class MemoryStorage {
  readonly #items = new Map<string, string>();
  readonly #changed: (key: string, value: string) => void;
  constructor(changed: (key: string, value: string) => void) {
    this.#changed = changed;
  }
  getItem(key: string): string | null {
    return this.#items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.#items.set(key, String(value));
    this.#changed(key, String(value));
  }
  removeItem(key: string): void {
    this.#items.delete(key);
  }
  /** Uygulamanın sakladığı kopya sonradan gelir; bu oturumda yazılmış değerin üstüne geçmez. */
  restore(saved: Record<string, unknown>): string[] {
    const keys = Object.keys(saved).filter((key) => typeof saved[key] === 'string' && !this.#items.has(key));
    for (const key of keys) this.#items.set(key, saved[key] as string);
    return keys;
  }
}

/** Türkçe sayı biçimi isteyen hoca kodu, sayfa İngilizceyken İngilizce biçim alır. */
export function localizedNumberFormat(original: typeof Intl.NumberFormat, locale: string): typeof Intl.NumberFormat {
  return new Proxy(original, {
    construct: (target, [wanted, options]) => new target(wanted === 'tr-TR' ? locale : wanted, options),
  });
}

/**
 * İşçiyi başlatan blob: önce ortak hazırlık, sonra hocanın dosyası (mutlak adresle). Klasik işçidir, çünkü tarayıcı yalıtılmış
 * (opak kökenli) sayfada modül işçisini blob'dan açmaz. Dosyalar inerken gelen iletiler saklanıp sırayla verilir.
 */
export const workerSource = (file: string, base: string): string => {
  const [prelude, worker] = ['app/worker-prelude.js', file].map((path) => JSON.stringify(new URL(path, base).href));
  return `const early = [], keep = ({ data }) => early.push(data);
addEventListener("message", keep);
import(${prelude}).then(() => import(${worker})).then(() => {
  removeEventListener("message", keep);
  for (const data of early) dispatchEvent(new MessageEvent("message", { data }));
}).catch((error) => setTimeout(() => { throw error; }));`;
};

export function copyText(page: Document, text: string): Promise<void> {
  const area = page.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;top:0;opacity:0';
  page.body.append(area);
  area.select();
  const copied = page.execCommand('copy');
  area.remove();
  return copied ? Promise.resolve() : Promise.reject(new Error('copy'));
}

export function installShims(host: Window & typeof globalThis, base: string, language: string, storage: MemoryStorage): void {
  const define = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { value, configurable: true, writable: true });
  define(host, 'fetch', studioFetch(host.fetch.bind(host), base));
  define(host, 'localStorage', storage);
  define(host.Intl, 'NumberFormat', localizedNumberFormat(host.Intl.NumberFormat, language === 'en' ? 'en-US' : 'tr-TR'));
  define(host.navigator, 'clipboard', { writeText: (text: string) => copyText(host.document, text) });
  const NativeWorker = host.Worker, NativeImage = host.Image;
  define(host, 'Worker', function StudioWorker(file: string) {
    const url = URL.createObjectURL(new Blob([workerSource(file, base)], { type: 'text/javascript' }));
    return new NativeWorker(url, { name: language });
  });
  define(host, 'Image', function StudioImage() {
    const image = new NativeImage();
    image.crossOrigin = 'anonymous';
    return image;
  });
}
