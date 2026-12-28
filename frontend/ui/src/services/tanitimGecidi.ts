// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — TANITIM GEÇİDİ (INC-A-58 (1) + INC-A-62 (1)). Tanıtım (öğretici) açıkken uygulamanın BÜTÜN ağ kapıları — `apiClient`
 * (apiGet / apiPost / apiDelete), `korunanFetch` (AI yüklemeleri, kabin kamerası) ve `dosyaIndir` (PDF / CSV) — önce buraya sorar.
 *
 * YAZMA kararı (`yazmaKarari`), sırayla:
 *  1. GERÇEK ACİL DURDUR (`/hardware/emergency_stop`): geçit O AN (eşzamanlı) kapanır, istek GERÇEK sunucuya gider; ardından gelen
 *     `stop_all_coils` / `/session/stop` yedekleri de gerçeğe gider. 1. adım (ham `fetch`, emergencyStop.ts) zaten geçitsiz.
 *  2. `GERCEK_YAZMALAR` (oturum / kimlik, dil tercihi, hata günlüğü, önceden başlamış işin durdurulması): gerçeğe gider — kayıt ya da sürüş
 *     değildir; yutulursa çıkış, operatör kilidi ve PIN sessizce işlemez (DG-4 / GUV-6).
 *  3. Yapay zekâ kaydı isteğin BAŞLADIĞI kipe göre (XS-2): gerçek hastada başlayan analizin kaydı tanıtım açılsa da gerçeğe yazılır.
 *  4. Tanıtım deposunun tanıdığı (sayılı) yollar: örnek yanıt, ağ yok.
 *  5. TANINMAYAN yazma: gönderilmez, `ret` — çağıran BAŞARI GÖRMEZ (Y709).
 *  DURDURMA (`durdurma: true`) gerçek sunucuya da gider (INC-A-69 (2); D1.82 / Y47 "son söz durdurmanındır": gerçekte başlatma
 *  uçuştayken basılan Durdur'un yinelemesi, arada açılan tanıtımın örnek kartında kalmaz). Bu tanıtımda örnek seans başlamadıysa çağıran
 *  GERÇEK yanıtı görür. Başladıysa örnek yanıtı görür; gerçeğe de gider (`gercegeDe`) YALNIZ bu uygulamadan bir başlatma ağa çıktıysa
 *  (uçuşta ya da `BASLATMA_PAYI_MS` içinde bitti) — yanıtı okunur, doğrulanmazsa gerçek uyarı çıkar (DA-33). Aksi hâlde örnekte kalır:
 *  gerçekte durdurulacak bir şey yoktur, ama anahtarsız çalışan `/session/stop` başkasının SÜREN seansını habersiz bitirirdi (INC-A-73
 *  eşleşmemiş telefon · INC-A-76 (1) düz-HTTP kapısı · DA-40 canlı veri bayatken eşleşmiş telefon). ACİL DURDUR bu kurala girmez (1. madde).
 * ÖRNEK KAYIT (kimliği `tanitim-…` / negatif) tanıtım kapandıktan sonra gelse de gerçek sunucuya ASLA yazılmaz.
 *
 * Bu modül apiClient'e BAĞLI DEĞİL (`duzHttpKapisi` gibi): apiClient'i sahteleyen bir test geçidi sessizce silemesin.
 */
export type TanitimYontemi = "GET" | "POST" | "DELETE";

export interface TanitimGecidi {
  /** Deponun yanıtı; `undefined` = tanımıyor. */
  yanitla(yontem: TanitimYontemi, yol: string, govde?: unknown): { deger: unknown } | undefined;
  acilDurdurGecti(): void;
  /** DA-33: gerçeğe de giden durdurma doğrulanamadı → tanıtım kapanır, gerçek ekran görünür. */
  durdurmaTeyitsiz?(): void;
}

/** `deger`: örnek yanıt (ağ yok; `gercegeDe` → istek ayrıca gerçek sunucuya da gider) · `ret`: gönderilmedi, çağıran hata görür · `undefined`: gerçek sunucuya. */
export type GecitKarari = { deger: unknown; gercegeDe?: boolean } | { ret: true } | undefined;

let gecit: TanitimGecidi | null = null;
let nesil = 0;
const dinleyiciler = new Set<() => void>();
/** Tanıtım deposu açılırken kurar, kapanırken `null`. */
export function tanitimGecidiKur(g: TanitimGecidi | null): void {
  gecit = g;
  nesil += 1;
  dinleyiciler.forEach((d) => d());
}
/**
 * INC-A-69 (1): tanıtım her açılıp kapandığında artar. Kullanıcıya sorulan onay (`platformConfirm`) yalnız SORULDUĞU nesilde geçerlidir —
 * örnek ekranda açılan "Tümünü Sil" onayı tanıtım kapandıktan sonra verilirse gerçek kayıtlara uygulanmaz.
 */
export const tanitimGecidiNesli = (): number => nesil;
export function tanitimGecidiniDinle(f: () => void): () => void {
  dinleyiciler.add(f);
  return () => void dinleyiciler.delete(f);
}
export function tanitimGecidiAcik(): boolean {
  return gecit !== null;
}
export const tanitimDurdurmaTeyitsiz = (): void => gecit?.durdurmaTeyitsiz?.();

/** Tanıtımın verdiği hasta kimliği (örnek hasta + tanıtımda eklenenler) — gerçek kimlik (UUID / sayı) böyle başlamaz. */
export const TANITIM_KIMLIK_ONEKI = "tanitim-";
export const ornekKimlikMi = (id: unknown): boolean => typeof id === "string" && id.startsWith(TANITIM_KIMLIK_ONEKI);

/** `tanitim-` öneki kendini belli eder; eksi sayı ise yalnız KİMLİK yerinde örnektir (DA-39) — `?offset=-5` gibi gerçek bir istek yutulmaz. */
const ORNEK_YOL = /[/=,]tanitim-|\/(?:patients|history|ai\/log)\/-\d|[?&]session_ids?=(?:[^&]*(?:,|%2C))?-\d/i;
/** İstek tanıtımın örnek hastasına / örnek seansına mı ait (tanıtım o anda kapalı olsa bile)? */
function ornekKayitMi(yol: string, govde: unknown): boolean {
  if (ORNEK_YOL.test(yol)) return true;
  if (!govde || typeof govde !== "object") return false;
  const g = govde as { patient_id?: unknown; session_id?: unknown; result_detail?: { tanitim?: unknown } | null };
  return ornekKimlikMi(g.patient_id) || (typeof g.session_id === "number" && g.session_id < 0) || g.result_detail?.tanitim === true;
}

const ACIL_DURDUR_YOLU = "/hardware/emergency_stop";
/** Tanıtımda da GERÇEK sunucuya giden yazmalar: kimlik · dil · hata günlüğü · önceden başlamış işin durdurulması. Hasta kaydı / sürüş GİRMEZ. */
const GERCEK_YAZMALAR = [
  /^\/auth\/(desktop-session|exchange)$/, /^\/operators\/(lock|verify)$/, /^\/settings\/arayuz-dili$/, /^\/client\/error$/,
  /^\/(ai\/pro\/hazirlik|ikiz\/kamera|moduller)\/durdur$/, /^\/moduller\/birak$/,
];
const AI_KAYDI = /^\/ai\/log$/;

/** Sunucunun YALNIZ eşleşmiş istemciye yanıt verdiği uçlar: canlı veri + başlatma / bobin komutu (`security/auth.py`; durdurma uçları muaf). */
const KIMLIK_ISTEYEN = /^\/(dashboard-snapshot|session\/start|coil\/(batch|\d+\/control))$/;
/** DA-32: adres A → B → A dönebilir, geç kalan yanıt gelebilir → her istemcinin reddi AYRI tutulur. */
const reddedilenler = new Set<string>();
/**
 * INC-A-73: sunucunun istemciler için SON kimlik kararı. apiClient, gerçek sunucudan gelen her yanıtta çağırır; canlı veri tanıtımda da
 * okunduğu için ret geç gelse de işlenir. Karar vermeyen yanıt (ağ hatası, 5xx) öncekini DEĞİŞTİRMEZ ve hiç yanıt yoksa "reddedilmedi"dir:
 * eşleşmiş ama bağlantısı kopuk telefonda durdurma yutulmaz. Kabul edilen başlatma da kanıttır — onun STOP yinelemesi her durumda gider.
 * INC-A-76 (2): ret, isteğin GİTTİĞİ andaki `istemci`ye (adres + anahtar) aittir; kabul yalnız O istemcinin reddini düşürür, eşleşme
 * tamamlanınca hepsi düşer.
 */
export function kimlikKarariniIsle(yol: string, durumKodu: number, istemci: string): void {
  if (!KIMLIK_ISTEYEN.test(yol)) return;
  if (durumKodu === 401) reddedilenler.add(istemci);
  else if (durumKodu < 300) reddedilenler.delete(istemci);
}
/** `eslesmeTamam` çağırır: cihaz AYNI anahtarı vermiş olsa da eski ret geçersizdir. */
export function kimlikReddiniSil(): void {
  reddedilenler.clear();
}

/** Bobinleri sürebilen yazmalar — bilerek GENİŞ: listede eksik kalan uç, uçuştaki başlatmanın durdurmasını örnekte bırakırdı. */
const BASLATABILEN = /^\/(session|coil|ai\/pro|hardware|moduller)\//;
/** Başlatmanın yanıtı geldikten sonra "bu uygulama başlatmış olabilir" sayılan süre: STOP yinelemesi yanıttan hemen sonra gelir. */
export const BASLATMA_PAYI_MS = 60_000;
let ucustaBaslatma = 0;
let sonBaslatma = -Infinity;
/** Başlatma / bobin komutu şu an yolda mı (yanıtı gelmedi)? */
export const baslatmaUcusta = (): boolean => ucustaBaslatma > 0;
const baslatmaVar = (): boolean => baslatmaUcusta() || Date.now() - sonBaslatma < BASLATMA_PAYI_MS;
/**
 * DA-32 / DA-40: ağa çıkan her başlatma izlenir; dönen işlev istek bitince çağrılır. Eşleşmemiş reddi (401) hiçbir şey başlatmamıştır →
 * sayılmaz; öteki bütün sonuçlar (yanıtsız kalan, 5xx) başlatmış OLABİLİR.
 */
export function baslatmaIzle(yol: string): (durumKodu?: number) => void {
  if (!BASLATABILEN.test(yol)) return () => undefined;
  ucustaBaslatma += 1;
  return (durumKodu) => {
    ucustaBaslatma -= 1;
    if (durumKodu !== 401) sonBaslatma = Date.now();
  };
}

export function yazmaKarari(yontem: "POST" | "DELETE", yol: string, govde: unknown, durdurma: boolean, istemci = ""): GecitKarari {
  const ornek = ornekKayitMi(yol, govde);
  if (!gecit) return ornek ? { ret: true } : undefined;
  const yolu = yol.split("?")[0];
  if (yolu === ACIL_DURDUR_YOLU) {
    const g = gecit;
    tanitimGecidiKur(null);
    g.acilDurdurGecti();
    return undefined;
  }
  if (GERCEK_YAZMALAR.some((k) => k.test(yolu)) || (AI_KAYDI.test(yolu) && !ornek)) return undefined;
  const yanit = gecit.yanitla(yontem, yol, govde);
  if (durdurma) return yanit && { ...yanit, gercegeDe: baslatmaVar() && !reddedilenler.has(istemci) };
  return yanit ?? { ret: true };
}

/** OKUMA: tanıtım deposu biliyorsa örnek veri; bilmiyorsa gerçek sunucudan yalnız okuma. */
export function okumaKarari(yol: string): { deger: unknown } | undefined {
  return gecit?.yanitla("GET", yol);
}

/** Tanıtım KAPALIYKEN gönderilmiş gövdeler: 429'da kendiliğinden yinelenen gerçek analiz AYNI gövdeyle gelir → tanıtım yanıtına düşmez (XS-2). */
const gercekGovdeler = new WeakSet<object>();

/** JSON dizgisi gövde (`seansSablonlari`) → nesne; çözülmeyen (`FormData`, düz metin, gövdesiz) → `undefined`. */
function dizgiGovde(govde: unknown): unknown {
  try {
    return JSON.parse(govde as string);
  } catch {
    return undefined;
  }
}

/** Ham ağ çağrısı (`korunanFetch`) için karar — tam adres; yol `…/api` sonrasıdır. */
export function hamKarar(url: string, init?: RequestInit): GecitKarari {
  const yol = url.replace(/^https?:\/\/[^/]+(?:\/api(?=\/))?/i, "");
  if ((init?.method ?? "GET").toUpperCase() === "GET") return okumaKarari(yol);
  const govde = init?.body as unknown;
  if (govde && typeof govde === "object") {
    if (!gecit) gercekGovdeler.add(govde);
    else if (gercekGovdeler.has(govde)) return undefined;
  }
  return yazmaKarari("POST", yol, dizgiGovde(govde), false);
}

/** Bu adresten rapor indirilmesin mi: tanıtım açık ya da adres örnek kayda ait. */
export function indirmeTanitimdaMi(url: string): boolean {
  return gecit !== null || ORNEK_YOL.test(url.replace(/^https?:\/\/[^/]+/i, ""));
}
