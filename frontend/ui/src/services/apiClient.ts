// Author: mertaygn, cglrgrkn
import { serviceConfig } from "@/services/config";
import { activeProfile, setActiveProfile } from "@/services/activeProfile";
import { Alert, Platform } from "react-native";
import { emitToast, noteJobError } from "@/services/toastBridge";
import { uygulamaIciOnay } from "@/services/okBridge";
import { etkinDilDegeri } from "@/i18n/state";
import i18n from "i18next";
import { isCleartextAllowed, isPrivateHost } from "@/services/plainHttpGate";
import { baslatmaIzle, kimlikKarariniIsle, okumaKarari, tanitimDurdurmaTeyitsiz, tanitimGecidiAcik, tanitimGecidiNesli, yazmaKarari } from "@/services/tourGateway";
import { durdurmaOnaylandi } from "@/services/stopConfirm";
import { noteRefusal, readRefusal } from "@/services/accessInfo";
import { eslesmeGerekli, eslesmemisRetKaydet, eslesmemisSonRet, eslesmemisYanitMi } from "@/services/pairingState";
// D3.39: düz-HTTP kapısı tek kaynak `duzHttpKapisi` — eski içe aktaranlar için buradan da dışa aktarılır.
export {
  GuvensizBaglantiHatasi,
  guvensizBaglantiBildir,
  ipv4Oktetleri,
  isCleartextAllowed,
  isPrivateHost,
  korunanFetch,
  soketAdresiGuvenliMi,
} from "@/services/plainHttpGate";

/** Uyarı UYGULAMA İÇİ pencerede (`okBridge`): web'de tarayıcı yerlisinin "127.0.0.1:8000 şunu diyor:" başlığı yok (YH-A4), telefonda
 *  sistem penceresi ACİL DURDUR'u kapatmaz (GK6 YENİ-A10). Sağlayıcı takılı değilse window.alert / Alert.alert'e düşer.
 *  `guvenlik`: bobinlerin hâlâ sürüyor olabileceğini söyleyen uyarı — açık bir sorunun arkasında beklemez, önüne çıkar (H4-D.4). */
export function platformAlert(title: string, message: string, secenek: { guvenlik?: boolean } = {}) {
  if (uygulamaIciOnay({ baslik: title, govde: message, tur: "uyari", ...secenek })) return;
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") window.alert(`${title}\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

/** `tehlikeli` (TG 3): geri alınamaz silme / maskeleme — onay düğmesi kırmızı çizilir. `seansaBagli`: `okBridge.OnayIstegi`. */
export interface OnaySecenekleri { tehlikeli?: boolean; seansaBagli?: boolean }

/** Web-güvenli onay diyaloğu. INC-A-69 (1): onay yalnız SORULDUĞU kipte geçerlidir — pencere açıkken tanıtım açıldı / kapandıysa yanıt
 *  ne olursa olsun `false` (yerli Alert dışarıdan kapatılamaz; örnek ekranın "Tümünü Sil" onayı gerçek hastaları silerdi). */
export async function platformConfirm(title: string, message: string, confirmLabel: string = i18n.t("ortak.onayla"), secenek: OnaySecenekleri = {}): Promise<boolean> {
  const nesil = tanitimGecidiNesli();
  return (await onaySor(title, message, confirmLabel, secenek)) && nesil === tanitimGecidiNesli();
}

/** Önce UYGULAMA İÇİ pencere (İptal / Esc / geri tuşu → false; `platformAlert` ile aynı neden); sağlayıcı takılı değilse window.confirm /
 *  Alert.alert'e düşer (onay hiçbir yolda sessizce "evet" sayılmaz). */
function onaySor(title: string, message: string, confirmLabel: string, secenek: OnaySecenekleri): Promise<boolean> {
  const tehlikeli = secenek.tehlikeli === true;
  const icte = uygulamaIciOnay({ baslik: title, govde: message, onayEtiketi: confirmLabel, tur: "onay", ...secenek, tehlikeli });
  if (icte) return icte;
  if (Platform.OS === "web") {
    return Promise.resolve(typeof window !== "undefined" ? window.confirm(`${title}\n\n${message}`) : false);
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: i18n.t("ortak.iptal"), style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: tehlikeli ? "destructive" : "default", onPress: () => resolve(true) },
    ]);
  });
}

function showError(title: string, message: string, job?: string) {
  // F-6: önce non-blocking toast (medikal konsolda bloklayan window.alert kötü UX); ToastProvider
  // kayıtlı değilse (mount öncesi / native provider'sız) bloklayan alert'e fallback. platformConfirm
  // (yıkıcı-onay) DEĞİŞMEDİ — native dialog doğru.
  const metin = `${title}: ${message}`;
  if (!emitToast(metin, "error")) platformAlert(title, message);
  else if (job) noteJobError(job, metin);
}

/** Jeton 402'sinin ret sebebi (backend `security/token.py::JETON_SEBEP_BASLIGI`; CORS `expose_headers`'ta):
 *  yetersiz · borc_tavani · cevrimdisi · kimlik_yok. */
export const JETON_SEBEP_BASLIGI = "X-PEMF-Jeton-Sebep";

/** 402 penceresinin başlığı — S-4B.5 (sahip kararı 2026-10-19): ücretlendirme açıkken internetsiz AI analizi yapılmaz; bu ret
 *  "jeton bitti" DEĞİL, "internet yok"tur ve öyle söylenmeli (kullanıcı jeton almaya kalkmasın). Başlık okunamazsa (eski backend /
 *  CORS) "Jeton hakkı" kalır — `detail` metni yine nedeni söyler. */
export function jetonRedBasligi(sebep: string | null | undefined): string {
  return sebep === "cevrimdisi" ? i18n.t("ortak.hata.internetGerekli") : i18n.t("ortak.hata.jetonHakki");
}

/** İstek opsiyonları — `silent: true` arka-plan poll'lerinde hata pop-up'ını bastırır. */
export interface ApiOpts {
  silent?: boolean;
  /** ⚠️ C2-4.3 (2-C incelemesi · Y87 ilkesi): bu istek için operatör jetonu — modül düzeyindeki ŞU ANKİ jeton yerine. Uzun
   *  süren bir iş (AI analizi) BAŞLADIĞI andaki hekimin adına kaydedilsin diye; uçuşta "Geçiş yap" ile başka hekime geçilince
   *  kayıt eskiden yeni hekime imzalanıyordu. `null` → jetonsuz. Alan verilmezse davranış AYNI. Güvenli taban kapısı aynen.
   *  Yalnız `apiPost`ta uygulanır. */
  operatorJetonu?: string | null;
  /** HTTP hata durumunda (response.ok=false) durum kodunu bildirir.
   *
   *  NEDEN: `apiPost` hata halinde `fallback` döner ve durum kodunu YUTAR. Bazı uçlarda kodun
   *  KENDİSİ anlamlıdır — operatör PIN doğrulamasında 401 "PIN hatalı", 423 "kilitlendi" demek
   *  ve kullanıcıya bambaşka mesaj gösterilmeli (kilitliyken "PIN hatalı" demek, kullanıcıyı
   *  boşuna denemeye devam ettirir). EKLEMELİ ve opsiyonel: mevcut çağıranlar etkilenmez.
   *
   *  ⚠️ 2026-08-09 EKLEME — `detail`: sunucunun GEREKÇESİ. Bazı reddedişlerde durum kodu tek
   *  başına yetmez; kullanıcının NE YAPACAĞINI bilmesi gerekir. Somut olay: tıbbi kayıt DB'si
   *  açılamadığında `/api/session/start` 503 + "veritabanı açılamadı, seans başlatılamaz" döner,
   *  ama istemci bunu yutup genel "Sunucuya veri gönderilirken bir hata oluştu" gösteriyordu →
   *  veteriner hasta masadayken sebebi ANLAYAMIYORDU. Argüman EKLEMELİ: mevcut çağıranlar
   *  (tek parametreli lambda'lar) etkilenmez.
   */
  onHttpError?: (status: number, detail?: string, govde?: unknown) => void;
  /** TE-14 (d) (tezgâh 15-12 `kt_2_0hz_park`): HTTP ret gerekçesini ÇAĞIRAN gösterir (yalnız `apiPost`) — genel "Sunucu Hatası: …"
   *  tostu ÇIKMAZ. 0 Hz seans reddi hem bu tostta hem Kontrol'ün "Hata" penceresinde (aynı metin, iki yer) görünüyordu ve kullanıcı
   *  girdisi sorunu "Sunucu Hatası" diye başlıyordu. Gerekçe `onHttpError` ile alınır; 402 (jeton), eşleşmemiş ret, zaman aşımı ve
   *  ağ hatası yolları AYNEN. EKLEMELİ: mevcut çağıranlar etkilenmez. */
  gerekceyiCagiranGosterir?: boolean;
  /** Yalnız `apiPost`: yanıt süresi dolunca çağrılır; verilirse iletiyi ÇAĞIRAN gösterir, genel zaman aşımı tostu çıkmaz. İstek sunucuya
   *  ulaşmıştır, sonradan yine de işlenebilir (GK6 YENİ-C17: geciken seans başlatma). */
  onTimeout?: () => void;
  /** GK6 YENİ-2 / YENİ-8: isteğin işi (yalnız `apiPost`) — hata iletisi aynı iş yeniden başlayınca kapanır (`toastBridge.startJob`). */
  job?: string;
  /** Bu istek için zaman aşımı (ms). Verilmezse REQUEST_TIMEOUT_MS (8sn).
   *
   *  NEDEN GEREKLİ: 8sn, kontrol/telemetri uçları için doğru ama AI ÇIKARIMI için çok kısa.
   *  Modeller GECİKMELİ yüklenir (`_get_or_load_model`) → İLK çağrı modeli diskten açar, bazıları
   *  ayrıca numba/librosa JIT derlemesi yapar. Bu makinede ÖLÇÜLDÜ (2026-08-06, soğuk backend):
   *      /ai/disease    ilk 3.2 sn   → sonraki 0.01 sn
   *      /ai/sound/cat  ilk 28.0 sn  → sonraki 0.06 sn
   *  8sn sınırı, ilk çağrıyı sessizce iptal ediyordu (aşağıdaki AbortError yolu) → kullanıcı
   *  "analiz boş döndü" görüyor, ikinci denemede model artık yüklü olduğu için ANINDA çalışıyor.
   *  AI çağrıları için AI_TIMEOUT_MS kullanın. */
  timeoutMs?: number;
  /** Zaman aşımında gösterilecek metin (yalnız `apiPost`; verilmezse varsayılan "Tekrar deneyin — model yüklemesi" metni).
   *
   *  ⚠️ D2.E03 (Y84): varsayılan metin AI çıkarımı içindir; yedek alma / geri yüklemede "Tekrar deneyin" demek kayıtları
   *  ÇOĞALTIYORDU (ikinci istek ilk geri yükleme sürerken). Çağıran işine uygun metni verir (`services/dataMove.ts`).
   *  EKLEMELİ: mevcut çağıranlar etkilenmez. */
  zamanAsimiMesaji?: string;
  /** Bağlantı reddi / kopmasında (fetch reddi — zaman aşımı DEĞİL) gösterilecek metin (yalnız `apiPost`). Verilmezse bugünkü gibi
   *  tost YOK (global "Çevrimdışı" göstergesine bırakılır).
   *
   *  ⚠️ D2-3.5 (2-D incelemesi): uzun yedek alma / geri yüklemede bağlantı koparsa işlem cihazda sürüyor olabilir; ekran HİÇBİR şey
   *  söylemiyordu (Y84 zaman aşımı metninin ikizi yoktu). EKLEMELİ: mevcut çağıranlar etkilenmez. */
  agHatasiMesaji?: string;
  /** ⚠️ D3I-A1.3 · Ö.4-Y8: YALNIZ durdurma çağrıları (ACİL DURDUR yedekleri, `stop_all_coils`, seans / bobin Durdur) — düz-HTTP
   *  kapısına BAĞLANMAZ (yalnız `apiPost`). Eskiden genel `http://` tabanında ACİL DURDUR 4 yerine 1 istek, Durdur 0 istek
   *  gönderiyordu. Başlıklar AYNI (`authHeaders`: Bearer / operatör jetonu güvenli taban kapısında kalır). Kullanım yerleri
   *  kapıda sabit: `estop.Y8.plainHttp.D3I.test.tsx`. */
  durdurma?: boolean;
  /** SHP-23 (1) (A:G8.1): tanıtım kipi açıkken bile GERÇEK sunucudan oku (yalnız `apiGet`) — canlı veri sağlayıcısının kendi
   *  yenilemesi gerçek kartın durumunu izlemeye devam eder (gerçek kart sürerse tanıtım kapanır). */
  gercek?: boolean;
}

/** INC-A-62 (1) (Y709): tanıtımda TANINMAYAN yazma gönderilmez ve başarı da DÖNMEZ — çağıran `fallback` alır, nedeni söylenir.
 *  Örnek kaydın geç kalan yazması (tanıtım kapanmış) sessizdir: ekranı zaten kapandı. */
function tanitimdaYapilmaz<T>(fallback: T, opts?: ApiOpts): T {
  if (!tanitimGecidiAcik()) return fallback;
  const neden = i18n.t("ogretici.gecit.yapilmaz");
  opts?.onHttpError?.(409, neden);
  if (!opts?.silent && !opts?.gerekceyiCagiranGosterir) emitToast(neden, "info");
  return fallback;
}

/** INC-A-76 (2): sunucunun kimlik kararı bu adres + anahtara aittir (`tourGateway.kimlikKarariniIsle`). */
const istemciKimligi = (): string => `${serviceConfig.apiBaseUrl}|${serviceConfig.apiToken}`;

/** Kontrol'ün Durdur'u iki istek yollar (seans + bobinler): ikisi de doğrulanmazsa uyarı BİR kez çıkar. */
let sonTeyitsizUyari = -Infinity;
/** INC-A-69 (2): örnek seansın durdurması gerçek sunucuya da gider — gerçekte başlamış işte yutulmaz (ne zaman: `yazmaKarari`). Ö.4-Y8:
 *  STOP düz-HTTP kapısına bağlanmaz. INC-A-74 (1): yanıtsız cihazda istek öteki çağrılar gibi 8 sn'de bırakılır.
 *  DA-33: çağıran örnek yanıtı gördüğü için gerçek yanıtı BURASI okur — durduğu doğrulanmazsa tanıtım kapanır ve gerçek uyarı çıkar. */
async function durdurmayiGercegeDeYolla(path: string, body: unknown): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let yanitGeldi = false;
  try {
    const yanit = await fetch(`${serviceConfig.apiBaseUrl}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(body), signal: ctrl.signal,
    });
    yanitGeldi = true;
    if (yanit.ok && durdurmaOnaylandi(await yanit.json())) return;
  } catch {
    /* bağlantı yok / yanıt gelmedi / gövde okunamadı → doğrulanmadı */
  } finally {
    clearTimeout(timer);
  }
  tanitimDurdurmaTeyitsiz();
  if (Date.now() - sonTeyitsizUyari < REQUEST_TIMEOUT_MS) return;
  sonTeyitsizUyari = Date.now();
  platformAlert(i18n.t("kontrol.ekran.durdurmaOnaylanamadi"),
    yanitGeldi ? i18n.t("kontrol.ekran.durdurmaOnaylanamadiGovde") : i18n.t("seans.denetim.sunucuyaUlasilamadi"), { guvenlik: true });
}

/** AI çıkarım uçları için zaman aşımı — ilk çağrıdaki model yükleme + JIT derlemesini kapsar. */
export const AI_TIMEOUT_MS = 120000;

/** KD madde 0 (sahip 2026-11-10: "istemcideki 8 saniye sınırını kaldıralım, kamera bağlı değil zanneder kullanıcı"): kabin kamerası
 *  uçları (tarama) genel 8 sn sınırına BAĞLI DEĞİL. ÖLÇÜLDÜ: donanım dönüşümleri açıkken bir kamera 8–9 sn'de açılıp çözünürlük isteği
 *  15–24 sn sürüyordu (tarama 25 sn); sunucu düzeltmesiyle ~2 sn — üst sınır yalnız ASILI isteğe karşı (AI uçlarıyla aynı). */
export const KAMERA_TIMEOUT_MS = 120000;

/** SAHA HATASI 2026-08-12 — "signal is aborted" kullanıcıya GÖSTERİLİYORDU.
 *
 * Ev kullanıcısı fps + hastalık + ses analizlerini PEŞ PEŞE başlattı; ilk ikisi döndü, ses
 * `AbortError: signal is aborted without reason` verdi. Hemen ardından tek başına denediğinde
 * ANINDA sonuçlandı. Sebep: `cat_sound` ilk çağrıda numba/librosa JIT derler (ölçüm: tek
 * başına 28 sn) ve üç analizin CPU çekişmesinde o elle yazılmış 60 sn'lik sınırı aşıyordu.
 *
 * İki ayrı kusur vardı ve ikisi de burada kapanıyor:
 *   • Sınır tek kaynaktan gelmiyordu → 10 çağrı `AI_TIMEOUT_MS`e bağlandı.
 *   • İptal mesajı ham DOM metniydi. Zaman aşımı ile ağ hatası AYRI şeylerdir: ilkinde
 *     tekrar denemek İŞE YARAR (model artık bellekte), ikincisinde yaramaz.
 */
export const aiZamanAsimiMesaji = (): string => i18n.t("ortak.hata.aiZamanAsimi");

/** SAHA 2026-09-08 (masaüstü): her `fetch` reddi "Ağ veya sunucu hatası." diye gösteriliyordu.
 *  Gerçek sebep backend'e HİÇ ulaşmayan bir istekti (tarayıcı CSP ile `fetch(blob:)`'u kesti);
 *  kullanıcı "internet yok diye çalışmıyor" sandı, günlükte iz yoktu. Tarayıcının fetch reddi
 *  (`TypeError: Failed to fetch` / RN `Network request failed`) sunucu hatasından AYRI bir sınıftır:
 *  istek gönderilememiştir → eylem: bağlantı göstergesi + dosyayı yeniden seçme + yeniden başlatma. */
export const aiIstekGonderilemediMesaji = (): string => i18n.t("ortak.hata.aiGonderilemedi");

/** `response.json()` JSON olmayan gövdede düşer (vekil/portal sayfası, kesik yanıt). */
export const aiGecersizYanitMesaji = (): string => i18n.t("ortak.hata.aiGecersizYanit");

const _FETCH_REDDI = /failed to fetch|network request failed|networkerror|load failed/i;

/** AI isteği `catch`inden kullanıcıya gösterilecek TEK mesaj kaynağı (eylem söyler, ham metin
 *  göstermez). `varsayilan` çağıranın bağlamına özel metnidir; yalnız sınıflandırılamayan
 *  hatalarda kullanılır. */
export function aiHataMesaji(e: unknown, varsayilan = i18n.t("ortak.hata.agSunucu")): string {
  // `AbortController.abort()` → DOMException(name: "AbortError"). `instanceof DOMException`
  // React Native'de güvenilir DEĞİL (DOM yok) → ada bakılır; tarayıcı ve RN'de de aynı.
  const ad = (e as { name?: string } | null)?.name;
  const mesaj = String((e as { message?: unknown } | null)?.message ?? "");
  if (ad === "AbortError" || ad === "TimeoutError") return aiZamanAsimiMesaji();
  if (ad === "TypeError" && _FETCH_REDDI.test(mesaj)) return aiIstekGonderilemediMesaji();
  if (ad === "SyntaxError") return aiGecersizYanitMesaji();
  return varsayilan;
}

// Entitlement (abonelik tier/eklenti) header'ları — EntitlementContext günceller; backend
// tier-enforcement (PEMF_TIER_ENFORCED) AÇIKKEN kullanılır. Kapalıyken backend yok sayar (zararsız).
let _entitlementHeaders: Record<string, string> = {};
export function setEntitlementHeaders(tier: string | null, addons: string[] = []): void {
  _entitlementHeaders = tier ? { "X-PEMF-Tier": tier, "X-PEMF-Addons": addons.join(",") } : {};
}

/**
 * OPERATÖR JETONU (2026-08-09 denetimi, Tier 1) — kaydın SAHİBİ.
 *
 * PIN doğrulanınca backend kısa ömürlü bir jeton verir; yazma yollarında `operator_email`
 * gövdedeki beyandan DEĞİL bu jetondan türetilir. Eskiden beyan doğrudan yazılıyordu → cihaza
 * erişen herkes başka bir hekimin adına seans/AI/hasta kaydı açabiliyordu.
 *
 * ⚠️ `isSafeBackendBase` kapısına TABİDİR: Bearer ile aynı gerekçe — keşfedilen/zehirlenmiş bir
 * host'a operatör kimliğini teslim etmeyiz.
 */
let _operatorToken: string | null = null;
/** Dönen işlev yalnız BU jetonu siler: arada yeni kök kendi jetonunu kurduysa dokunmaz (bkz. `okBridge.setOnayIsleyici`). */
export function setOperatorToken(token: string | null): () => void {
  const mine = token || null;
  _operatorToken = mine;
  return () => { if (_operatorToken === mine) _operatorToken = null; };
}

/**
 * ETKİN ARAYÜZ PROFİLİ (SG.G1 / G2, sahip gözlemi 2026-10-13: "raporlar seans geçmişi vs de ayrılmalı profillere göre").
 *
 * `UserModeContext.setUserMode` günceller (profil KALICI DEĞİL — yalnız bellekte). Backend liste / rapor / KPI uçları
 * `X-PEMF-Profil` VARSA o profilin kayıtlarını döndürür ve yeni kaydı profiliyle yazar (`backend/server/src/pemf_backend/database/profile.py`);
 * başlıksız (eski) istemci bugünkü gibi süzgeçsiz görür. ERİŞİM KAPISI DEĞİL (profiller herkese açık) — kimlik / sır taşımaz,
 * bu yüzden güvenli-taban kapısına bağlı değildir.
 */
export const PROFIL_BASLIGI = "X-PEMF-Profil";
export const setProfilBasligi = setActiveProfile;

/**
 * ARAYÜZ DİLİ (I18N · Y157–Y161): `X-PEMF-Dil: tr|en` HER istekte — sunucu iletileri, PDF ve AI metinleri bu dilde döner
 * (`backend/server/src/pemf_backend/common/translate.py`). Değer `i18n/state.ts`'ten (i18n katmanı dil değişiminde EŞZAMANLI günceller; ayrı modül → içe
 * aktarma döngüsü yok). ⚠️ `Accept-Language` KULLANILMAZ: WebView2 / tarayıcı onu işletim sistemi dilinden kendisi doldurur; İngilizce
 * Windows'ta Türkçe seçili arayüze İngilizce yanıt dönerdi. Başlıksız eski istemci (yayındaki APK) = tr. Kimlik / sır TAŞIMAZ.
 */
export const DIL_BASLIGI = "X-PEMF-Dil";

/** `authHeaders()` + (verildiyse) isteğe özgü operatör jetonu (C2-4.3 — işin BAŞLADIĞI andaki hekim; bkz. `ApiOpts.operatorJetonu`). */
function _istekBasliklari(opts?: ApiOpts): Record<string, string> {
  const h = authHeaders();
  if (opts && "operatorJetonu" in opts) {
    delete h["X-PEMF-Operator"];
    if (opts.operatorJetonu && isSafeBackendBase(serviceConfig.apiBaseUrl)) h["X-PEMF-Operator"] = opts.operatorJetonu;
  }
  return h;
}

// Supabase erişim JWT'si — backend bunu Supabase'e iletip tier'ı DOĞRULAR (spoof-proof). Device
// auth X-API-Key kullandığından Authorization serbest. Bayatsa backend fail-open (tedavi bloklanmaz).
let _authBearer: string | null = null;
export function setAuthBearer(token: string | null): void {
  _authBearer = token || null;
}
/** 2.4.5: modül kilidi AÇIKKEN yedek kimlik (`AccessProvider`). `_authBearer` abonelik okumasından sonra, internetsiz girişte ise hiç kurulmaz;
 *  kimliksiz istek «giriş yapılmamış» sayılıp yanlış kapanırdı. Kilit kapalıyken `null` → başlıklar değişmez. */
let _fallbackBearer: string | null = null;
export function setFallbackBearer(token: string | null): void {
  _fallbackBearer = token || null;
}

/**
 * HESAP KUŞAĞI (CH1 · Y151, çoklu hesap) — e-posta hesabı her değiştiğinde (`hesapKusagiArtir`, `services/accountHop`) artar.
 * `apiGet` / `apiPost` / `apiDelete` isteğin BAŞLADIĞI kuşağı tutar; yanıt geldiğinde kuşak değişmişse yanıt ATILIR (çağırana
 * `fallback`, hata balonu / `onHttpError` YOK). Yarış: eski hesabın belirteciyle başlamış uçuştaki bir istek (jeton bakiyesi, liste,
 * abonelik) geçişten SONRA dönüp yeni hesabın ekranına eski hesabın verisini yazamaz.
 */
let _hesapKusagi = 0;
export function hesapKusagi(): number {
  return _hesapKusagi;
}
export function hesapKusagiArtir(): number {
  _hesapKusagi += 1;
  return _hesapKusagi;
}

/** Backend tabanı GÜVENLİ mi: https (tünel, TLS) VEYA RFC1918-LAN/localhost (yerel cihaz TLS'siz).
 * Keşfedilen/elle-girilen KEYFİ bir host'a (zehirli Supabase devices kaydı / sahte tünel) kurbanın
 * Supabase JWT'sini teslim etmemek için Authorization yalnız buraya eklenir. */
export function isSafeBackendBase(baseUrl: string): boolean {
  if (!baseUrl) return false;
  const m = baseUrl.match(/^(https?):\/\/([^/:]+)/i);
  if (!m) return false;
  const scheme = m[1].toLowerCase();
  const host = m[2].toLowerCase();
  // LAN (TLS'siz kabul edilen yerel klinik cihazı) her iki şemada da güvenlidir.
  if (isPrivateHost(host)) return true;
  // https TEK BAŞINA yeterli DEĞİL: `https://` ile başlayan HERHANGİ bir host'a (zehirli Supabase
  // devices kaydı, ele geçmiş/rotasyona uğramış trycloudflare adresi, kullanıcının elle girdiği
  // yanlış adres) kurbanın ~1 saatlik RLS-kapsamlı Supabase JWT'si teslim ediliyordu. Bearer artık
  // yalnız TANINAN tünel sağlayıcılarına gider; bilinmeyen host'a X-API-Key gider, JWT GİTMEZ.
  if (scheme !== "https") return false;
  const TRUSTED_TUNNEL_SUFFIXES = [".trycloudflare.com", ".cfargotunnel.com"];
  const extra = (process.env.EXPO_PUBLIC_PEMF_TRUSTED_HOSTS ?? "")
    .split(",").map((s: string) => s.trim().toLowerCase()).filter(Boolean);
  if (extra.includes(host)) return true;
  return TRUSTED_TUNNEL_SUFFIXES.some((sfx) => host.endsWith(sfx));
}

/** Backend auth (PEMF_REQUIRE_AUTH=1) açıksa X-API-Key + entitlement + Supabase-Bearer gönder. Token boşsa geriye uyumlu. */
export function authHeaders(): Record<string, string> {
  const bearer = _authBearer ?? _fallbackBearer;
  const bearerSafe = bearer && isSafeBackendBase(serviceConfig.apiBaseUrl);
  return {
    ...(serviceConfig.apiToken ? { "X-API-Key": serviceConfig.apiToken } : {}),
    ..._entitlementHeaders,
    // Supabase Bearer'ı YALNIZ güvenli tabana ekle: aksi halde poisoned/sahte host kurbanın
    // ~1sa RLS-kapsamlı JWT'sini ele geçirir (public-plaintext http'de de sızmasın).
    ...(bearerSafe ? { Authorization: `Bearer ${bearer}` } : {}),
    // Operatör jetonu da aynı kapıdan geçer (bkz. setOperatorToken).
    ...(_operatorToken && isSafeBackendBase(serviceConfig.apiBaseUrl)
      ? { "X-PEMF-Operator": _operatorToken } : {}),
    // SG.G1 / G2: etkin profil (bkz. setProfilBasligi) — görünüm ayrımı, kimlik değil.
    ...(activeProfile() ? { [PROFIL_BASLIGI]: activeProfile() as string } : {}),
    // I18N: etkin arayüz dili (bkz. DIL_BASLIGI) — her istekte.
    [DIL_BASLIGI]: etkinDilDegeri(),
  };
}

/** URL ile açılan (başlık taşıyamayan) kaynaklara dil parametresi: `?dil=tr|en` (ör. DEMA iframe / WebView). */
export function dilParametresiEkle(url: string): string {
  const ayirac = url.includes("?") ? "&" : "?";
  return `${url}${ayirac}dil=${etkinDilDegeri()}`;
}

// Asılı bağlantı (yarı-açık tünel / backend restart / captive portal) UI'yi sonsuza dek
// DONDURMASIN diye HER isteğe zaman aşımı. (Audit P0: apiClient tek korumasız fetch yoluydu →
// pairing kodu render olmuyor / butonlar "Kaydediliyor…"de takılı kalıyordu.)
const REQUEST_TIMEOUT_MS = 8000;

// NOT: 401'de token ASLA SİLİNMEZ. Kullanıcı bir kez (LAN veya uzaktan) bağlandıysa token
// saklı kalır; bir daha uğraştırılmaz. Yanlış/eski token, telefon LAN'a girince keşifteki
// provisionToken (/api/auth/token) ile OTOMATİK ve koşulsuz tazelenir. Silmek gereksiz olduğu
// gibi tünelde "bağlı ama kalıcı 401" tuzağı yaratıyordu.

// ORTA fix: 2xx yanıt gövdesi BOŞ veya JSON-OLMAYAN (captive-portal HTML) olabilir. Ham `response.json()`
// "Unexpected end of JSON input" fırlatıp BAŞARILI isteği hata sayıyordu → POST'ta çift-submit / yanlış hata.
// Güvenli: boş gövde = başarı (boş sonuç `{}`); JSON-olmayan gövde = gerçek hata → fallback.
async function parseJsonSafe<T>(response: Response, fallback: T): Promise<T> {
  const text = await response.text();
  // KRİTİK (crash zinciri): boş gövde eskiden `{}` döndürüyordu — ÇAĞIRANIN fallback'i DEĞİL.
  // Bu, çağrı sözleşmesini sessizce bozuyordu: `apiGet<Session[]|null>("/history/", null)`
  // boş 200'de `null` değil `{}` alıyor, `data !== null` geçiyor ve `sessions.filter(...)`
  // TypeError atıp Tedavi Geçmişi'ni beyaz ekrana düşürüyordu. Aynı şekilde
  // `apiGet<DashboardSnapshot|null>("/dashboard-snapshot", null)` → snapshot `{}` olup
  // Ana Ekran'daki `snapshot.activeTreatment.isActive` patlıyor ve ACİL DURDUR butonu
  // ekrandan kayboluyordu. Boş gövde = "veri yok" → çağıranın fallback'i doğru cevaptır.
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Durumu bir erişim / jeton / eşleşme reddi olabilir → gövdesi okunur. */
const olasiRet = (durum: number): boolean => durum === 401 || durum === 402 || durum === 403;

/** 2.4.5: istek modül / rol kilidine takıldı → hak bilgisi yeniden okunur. Deponun kendi isteği hariç (ret → istek → ret olmasın). */
function erisimReddiniBildir(path: string, durum: number, govde: unknown): void {
  if (!path.startsWith("/access/") && readRefusal(durum, (govde as { detail?: unknown } | null | undefined)?.detail)) noteRefusal();
}

export async function apiGet<T>(path: string, fallback: T, opts?: ApiOpts): Promise<T> {
  const tanitim = opts?.gercek ? undefined : okumaKarari(path);
  if (tanitim) return tanitim.deger as T;
  const url = `${serviceConfig.apiBaseUrl}${path}`;
  if (!isCleartextAllowed(serviceConfig.apiBaseUrl)) {
    console.error("Şifresiz istek engellendi (public host, http):", serviceConfig.apiBaseUrl);
    if (!opts?.silent) showError(i18n.t("ortak.hata.guvensizBaglanti"), i18n.t("ortak.hata.sifresizAdres"));
    return fallback;
  }
  // audit B-10.3: GET İDEMPOTENT → geçici ağ hatasında (fetch throw/timeout) 1 kez daha dene
  // (400ms sonra). HTTP hatasında (sunucu yanıt verdi) TEKRAR DENENMEZ. POST asla denenmez.
  const MAX_ATTEMPTS = 2;
  const kusak = _hesapKusagi; // CH1: yanıt başka hesabın kuşağında dönerse atılır
  const istemci = istemciKimligi();
  // TE-14 (i): bu uç bu anahtarla az önce "eşleştirilmemiş" diye reddedildi → ağa çıkmadan aynı ret (yoklamalar durmadan 401 almasın)
  const retAnahtari = `${url}|${serviceConfig.apiToken}`;
  const sonRet = eslesmemisSonRet(retAnahtari);
  if (sonRet) {
    opts?.onHttpError?.(sonRet.durum, sonRet.detail, sonRet.govde);
    return fallback;
  }
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { headers: authHeaders(), signal: ctrl.signal });
      kimlikKarariniIsle(path, response.status, istemci);
      if (kusak !== _hesapKusagi) return fallback; // CH1: hesap değişti — eski hesabın yanıtı ATILIR
      if (!response.ok) {
        console.error(`API GET Hatası [${response.status}]: ${url}`);
        // Y113: apiPost ile AYNI sözleşme — durum kodu ve sunucunun gerekçesi (`detail`) çağırana verilir (ör. `/operators`
        // 503 "Cihazın kimlik veritabanı okunamıyor — …" ile hazır-değil 503'ünü ayırmak için). Gövde okunamazsa akış bozulmaz.
        // LE1 (Y329): gövde 401 / 403'te de okunur — "eşleştirilmemiş cihaz" reddi eşleştirme rehberini açar.
        const govdeGerekli = !!opts?.onHttpError || olasiRet(response.status);
        let detail: string | undefined;
        let govdeHam: unknown;
        if (govdeGerekli) {
          try {
            govdeHam = await response.json();
            const govde = govdeHam as { detail?: unknown };
            if (typeof govde?.detail === "string" && govde.detail.trim()) detail = govde.detail.trim();
          } catch {
            /* JSON değil ya da boş gövde → detail yok */
          }
        }
        opts?.onHttpError?.(response.status, detail, govdeHam);
        erisimReddiniBildir(path, response.status, govdeHam);
        if (eslesmemisYanitMi(response.status, govdeHam)) {
          eslesmemisRetKaydet(retAnahtari, { durum: response.status, detail, govde: govdeHam }); // TE-14 (i)
          eslesmeGerekli(); // rehber açılır / şerit kalır — genel "Sunucu hatası" kutusu GÖSTERİLMEZ (ne yapılacağını rehber söyler)
          return fallback;
        }
        if (!opts?.silent) showError(i18n.t("ortak.hata.sunucuHatasi"), i18n.t("ortak.hata.sunucuIletisim"));
        return fallback;
      }
      const veri = await parseJsonSafe(response, fallback);
      return kusak === _hesapKusagi ? veri : fallback;
    } catch (error) {
      if (kusak !== _hesapKusagi) return fallback;
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 400)); // kısa geri-çekilme, sonra bir kez daha
        continue;
      }
      console.error(`API GET İstek Başarısız (${MAX_ATTEMPTS} deneme): ${path}`, error);
      // Bağlantı kopması BLOKLAYAN uyarı GÖSTERMEZ — global çevrimdışı banner durumu bildirir.
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  }
  /* istanbul ignore next -- ULASILAMAZ: döngünün her yolu döner; satır TypeScript dönüş tipi için */
  return fallback;
}

/** DELETE — apiPost ile AYNI iskelet (cleartext kapısı + zaman aşımı + authHeaders + parseJsonSafe),
 *  gövde YOK ve tekrar-deneme YOK (idempotent olsa da tekrar denemek yarış üretmesin).
 *
 *  NEDEN ayrı bir yardımcı: masaüstü oturum-devri sözleşmesi (E-özelliği, 2026-08-06)
 *  `DELETE /api/auth/desktop-session` dayatıyor — POST'la taklit edilemez. Tek tüketicisi
 *  bugün desktopSession.clearDesktopSession(); çıkış yapılırken backend'in BELLEKTEKİ devir
 *  oturumu da silinmeli, aksi halde sayfa yenilenince uygulama kendini tekrar hydrate eder
 *  ve masaüstünde "çıkış yapılamıyor" tuzağı oluşur. */
export async function apiDelete<T>(path: string, fallback: T, opts?: ApiOpts): Promise<T> {
  if (yazmaKarari("DELETE", path, undefined, false)) return tanitimdaYapilmaz(fallback, opts); // tanıtım deposu DELETE sahtelemez
  if (!isCleartextAllowed(serviceConfig.apiBaseUrl)) {
    console.error("Şifresiz istek engellendi (public host, http):", serviceConfig.apiBaseUrl);
    if (!opts?.silent) showError(i18n.t("ortak.hata.guvensizBaglanti"), i18n.t("ortak.hata.sifresizAdres"));
    return fallback;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const kusak = _hesapKusagi; // CH1
  try {
    const url = `${serviceConfig.apiBaseUrl}${path}`;
    const response = await fetch(url, {
      method: "DELETE",
      headers: { Accept: "application/json", ...authHeaders() },
      signal: ctrl.signal,
    });
    if (kusak !== _hesapKusagi) return fallback; // CH1: hesap değişti — eski hesabın yanıtı ATILIR
    if (!response.ok) {
      console.error(`API DELETE Hatası [${response.status}]: ${url}`);
      if (opts?.onHttpError || olasiRet(response.status)) { // Y812: apiGet / apiPost ile aynı sözleşme (durum kodu + sunucunun gerekçesi)
        const govde = (await response.json().catch(() => null)) as { detail?: unknown } | null;
        erisimReddiniBildir(path, response.status, govde);
        opts?.onHttpError?.(response.status, typeof govde?.detail === "string" && govde.detail.trim() ? govde.detail.trim() : undefined, govde);
      }
      if (!opts?.silent) showError(i18n.t("ortak.hata.sunucuHatasi"), i18n.t("ortak.hata.silmeHatasi"));
      return fallback;
    }
    const veri = await parseJsonSafe(response, fallback);
    return kusak === _hesapKusagi ? veri : fallback;
  } catch (error) {
    console.error(`API DELETE İstek Başarısız: ${path}`, error);
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export async function apiPost<T>(path: string, body: unknown, fallback: T, opts?: ApiOpts): Promise<T> {
  const istemci = istemciKimligi();
  const hataGoster = (baslik: string, metin: string) => showError(baslik, metin, opts?.job);
  const tanitim = yazmaKarari("POST", path, body, opts?.durdurma === true, istemci);
  if (tanitim) {
    if ("ret" in tanitim) return tanitimdaYapilmaz(fallback, opts);
    if (tanitim.gercegeDe) void durdurmayiGercegeDeYolla(path, body);
    return tanitim.deger as T;
  }
  if (opts?.durdurma !== true && !isCleartextAllowed(serviceConfig.apiBaseUrl)) {
    console.error("Şifresiz istek engellendi (public host, http):", serviceConfig.apiBaseUrl);
    if (!opts?.silent) hataGoster(i18n.t("ortak.hata.guvensizBaglanti"), i18n.t("ortak.hata.sifresizAdres"));
    return fallback;
  }
  const baslatmaBitti = opts?.durdurma === true ? null : baslatmaIzle(path);
  let durumKodu: number | undefined;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const kusak = _hesapKusagi; // CH1
  try {
    const url = `${serviceConfig.apiBaseUrl}${path}`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ..._istekBasliklari(opts),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    durumKodu = response.status;
    kimlikKarariniIsle(path, durumKodu, istemci);
    if (kusak !== _hesapKusagi) return fallback; // CH1: hesap değişti — eski hesabın yanıtı ATILIR
    if (!response.ok) {
      console.error(`API POST Hatası [${response.status}]: ${url}`);
      // Sunucunun gerekçesi (FastAPI `detail`). Gövde okunamazsa akış BOZULMAZ — hata yolunda
      // ikinci bir hata üretmek, asıl hatayı gizlerdi.
      let detail: string | undefined;
      // ⚠️ GÖVDE de taşınır (2026-08-22): bazı hata yanıtları YAPISAL bilgi içerir ve o bilgi
      // güvenlikle ilgilidir. Somut olay: `/session/stop` donanım STOP'u doğrulanamayan bobin
      // varsa 409 döner ve `hardware_stop_unconfirmed` listesini gövdede taşır. Yalnız `detail`
      // dizesini geçirmek, çağıranı o listeyi metinden AYRIŞTIRMAYA zorlardı.
      let govdeHam: unknown;
      try {
        govdeHam = await response.json();
        const govde = govdeHam as { detail?: unknown };
        if (typeof govde?.detail === "string" && govde.detail.trim()) detail = govde.detail.trim();
      } catch {
        /* JSON değil ya da boş gövde → detail yok */
      }
      erisimReddiniBildir(path, response.status, govdeHam);
      opts?.onHttpError?.(response.status, detail, govdeHam);   // çağıran koda göre farklı davranabilsin (bkz. ApiOpts)
      // LE1 (Y329): eşleştirilmemiş cihaz reddi → rehber (genel hata kutusu yok). ACİL DURDUR bu yola girmez (backend'de muaf).
      if (eslesmemisYanitMi(response.status, govdeHam)) {
        eslesmeGerekli();
        return fallback;
      }
      // TOKEN-SYSTEM Adım 4.4 (2026-08-22): 402 = TİCARİ red (jeton kapısı) — genel "Sunucu
      // Hatası" kutusuna KARIŞTIRILMAZ. Karışırsa kullanıcı "cihaz bozuldu" sanır; oysa durum
      // "jeton bitti, tedavi çalışıyor" ve kapının `detail` mesajı bunu zaten Türkçe söylüyor.
      // Bayrak (PEMF_JETON_ENFORCED) kapalıyken bu dal HİÇ tetiklenmez — bugünkü canlı davranış.
      if (response.status === 402) {
        let sebep: string | null = null;
        try {
          sebep = response.headers?.get?.(JETON_SEBEP_BASLIGI) ?? null;
        } catch {
          /* başlık okunamadı → genel "Jeton hakkı" başlığı */
        }
        if (!opts?.silent) {
          hataGoster(
            jetonRedBasligi(sebep),
            detail ||
              (sebep === "cevrimdisi"
                ? i18n.t("ortak.hata.aiInternetGerekir")
                : i18n.t("ortak.hata.jetonYetersiz")),
          );
        }
        return fallback;
      }
      // Gerekçe varsa ONU göster: "veritabanı açılamadı, seans başlatılamaz" ile "bir hata oluştu"
      // arasındaki fark, veterinerin sorunu çözebilmesi ile çözememesi arasındaki farktır.
      if (!opts?.silent && !opts?.gerekceyiCagiranGosterir) {
        hataGoster(i18n.t("ortak.hata.sunucuHatasi"), detail || i18n.t("ortak.hata.gondermeHatasi"));
      }
      return fallback;
    }
    const veri = await parseJsonSafe(response, fallback);
    return kusak === _hesapKusagi ? veri : fallback;
  } catch (error) {
    if (kusak !== _hesapKusagi) return fallback; // CH1: eski hesabın zaman aşımı / ağ hatası yeni hesaba balon göstermez
    console.error(`API POST İstek Başarısız: ${path}`, error);
    // ZAMAN AŞIMI ≠ bağlantı kopması. Kopmayı global "Çevrimdışı" banner'ı zaten bildiriyor, o
    // yüzden pop-up göstermiyoruz. Ama zaman aşımında bağlantı VARDIR ve banner çıkmaz → kullanıcı
    // HİÇBİR geri bildirim almadan boş ekranla kalıyordu ("analiz boş döndü" şikâyetinin sebebi:
    // AI ilk çağrısı 8sn sınırını aşıp sessizce iptal ediliyordu). Zaman aşımını AÇIKÇA söyle.
    const timedOut = (error as { name?: string })?.name === "AbortError";
    if (timedOut && opts?.onTimeout) {
      opts.onTimeout();
    } else if (timedOut && !opts?.silent) {
      hataGoster(
        i18n.t("ortak.hata.zamanAsimiBaslik"),
        opts?.zamanAsimiMesaji ??
          i18n.t("ortak.hata.zamanAsimiGovde"),
      );
    } else if (opts?.agHatasiMesaji && !opts?.silent) {
      hataGoster(i18n.t("ortak.hata.cihazaUlasilamadi"), opts.agHatasiMesaji);
    }
    return fallback;
  } finally {
    clearTimeout(timer);
    baslatmaBitti?.(durumKodu); // yanıtsız kaldıysa kod yok → başlatmış olabilir
  }
}
