// Author: mertaygn, cglrgrkn
/**
 * PEMF bağlantı KEŞİF MERDİVENİ — temassız, sıfır-konfig.
 * =======================================================
 * Sıra:
 *   1. Kayıtlı adres (AsyncStorage)
 *   2. mDNS / Bonjour  (_pemfvet._tcp:8000) — AYNI WiFi'de oto-bağlan
 *   3. Subnet tarama   (mDNS yoksa fallback)
 *   4. Supabase remote (device_id ile güncel tunnel_url) — FARKLI WiFi, QR YOK
 *
 * /api/health'ten dönen deviceId saklanır → sonraki uzaktan bağlantı için eşleşme.
 * Web'de (backend'den serve edilir) origin zaten doğrudur; hızlı geçilir.
 *
 * BE 1 · Y229 (yalnız telefon / yerel yol; web DEĞİŞMEZ): `discoverBackend("kayitliHemen")` kayıtlı ÖZEL ağ adresini sağlık
 * denetimi BEKLEMEDEN uygular (PC kapalıyken soket telefonun kendi 127.0.0.1'ini arıyordu) · `discoverBackend("hafif")` =
 * kayıtlı adres + kısa mDNS (bağlantı yokken ~5 sn'de bir); ağır basamaklar (uzak + /24) yalnız tam merdivende.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "i18next";
import {
  updateServiceConfig,
  servisTabanlariniCoz,
  serviceConfig,
  setStoredDeviceId,
  getStoredDeviceId,
  setStoredApiToken,
  setStoredEslestirmeSirri,
  anahtariCihazaBagla,
  halkadakiAnahtar,
  halkadaAnahtarVar,
} from "@/services/config";
import { deviceConnected } from "@/services/deviceData";
import { getRemoteUrlForDevice } from "@/services/deviceRegistry";
import { ipv4Oktetleri, isPrivateHost } from "@/services/apiClient";
import { korunanFetch, kullaniciBilgisiVar } from "@/services/duzHttpKapisi";
import { eslesmeGerekli, eslesmemisYanitMi } from "@/services/eslesmeDurumu";

const ADDR_KEY = "@pemf_server_address";
const HEALTH_TIMEOUT_MS = 2500;
const MDNS_TIMEOUT_MS = 4000;
const HAFIF_MDNS_MS = 2500; // BE 1(b): hafif yoklamanın mDNS'i kayıtlı adresle AYNI ANDA — tur ~2,5 sn, 5 sn aralığa sığar

export type DiscoverySource = "current" | "saved" | "mdns" | "subnet" | "remote" | "none";
/** "tam" = merdivenin tamamı · "hafif" = kayıtlı adres + kısa mDNS · "kayitliHemen" = kayıtlı ÖZEL ağ adresini sınamadan uygula. */
export type KesifKipi = "tam" | "hafif" | "kayitliHemen";
export interface DiscoveryResult {
  address: string;
  source: DiscoverySource;
}

function toBase(addr: string): string {
  return addr.startsWith("http") ? addr.replace(/\/$/, "") : `http://${addr}:8000`;
}

/** Adresin host kısmı (şema/port/yol olmadan). GI3 GB-A4: kullanıcı bilgili adres (`http://192.168.1.5:1@evil:8000`) → "" — özel ağ
 *  SAYILMAZ (eskiden `192.168.1.5` dönüp tünel / genel adres için ZORUNLU cihaz kimliği denetimini atlatıyordu). */
function hostOf(addr: string): string {
  if (kullaniciBilgisiVar(addr)) return "";
  return String(addr || "")
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .toLowerCase();
}

/** TEMASSIZ UZAKTAN AUTH: YERELken (LAN) cihazın api_token'ını çekip saklar. Backend bu endpoint'i
 *  UZAK (tünel) isteğe 403 verir → token YALNIZ aynı-WiFi'deyken alınır. Sonra farklı ağda tünel
 *  üzerinden HTTP (X-API-Key) + WS (?token=) bu token'la geçer. (Auth alanı UI'dan kaldırıldığı için
 *  uzaktan auth aksi halde imkânsızdı → "uzaktan bağlanıyor ama veri/WS 401" kök çözümü.) */
async function provisionToken(base: string, gecersiz?: () => boolean): Promise<void> {
  // INC-E-17: nesil istekten ÖNCE de eskidiyse (sağlık yanıtı beklenirken başka kaynak bağlandı) yan etkili anahtar isteği hiç gitmez.
  if (gecersiz?.()) return;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    // D3.39 (B-6.1): cihaz jetonu düz-HTTP kapısından — genel http adresinden jeton ALINMAZ (kapı fırlatır → yut).
    const res = await korunanFetch(`${base}/api/auth/token`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) {
      // LE1 (Y329): cihaz bulundu ama bu telefon EŞLEŞTİRİLMEMİŞ (LAN artık eşleştirmesiz anahtar vermez) ve saklı anahtarı da
      // yok → rehber açılışta kendiliğinden açılsın (ilk korunan istek beklenmez). Saklı anahtar varsa sessiz: geçerliyse çalışır,
      // eskiyse ilk korunan istek aynı sinyali verir. ACİL DURDUR bu akışa bağlı değil.
      if (res.status === 403 && !serviceConfig.apiToken) {
        const g = await res.json().catch(() => null);
        if (eslesmemisYanitMi(res.status, g)) eslesmeGerekli();
      }
      return; // uzak=403 / eski-backend=404 → mevcut saklı token korunur
    }
    const d = await res.json();
    // INC-E-14: yanıt beklenirken başka kaynak bağlandıysa (tam turun nesli eskidi) kaybeden adayın anahtarı YAZILMAZ — eskiden adres A,
    // anahtar C (LAN'da anahtar veren eski backend) → 401 → eşleştirme rehberi.
    if (d?.token && !gecersiz?.()) await setStoredApiToken(String(d.token));
  } catch {
    /* ignore */
  }
}

/** TEMASSIZ UZAKTAN PAIRING: 6-haneli eşleştirme kodunu cihaz api_token'ıyla takas eder (hiç
 *  LAN'a girmemiş telefon kod-yolu için — kodun kendisi kimlik; backend tünelden kabul eder,
 *  kaba-kuvvete karşı throttle'lı). Başarılıysa token saklanır → uzaktan HTTP + WS auth geçer. */
/** S-242.4: eşleşmede cihaz ekranının "Eşleşmiş cihazlar" listesinde görünecek ad — Android'de üretici + model (yeni bağımlılık YOK:
 *  `Platform.constants` Brand / Model), web'de "Tarayıcı", yoksa "Telefon" (istemci dilinde; cihazda VERİ olarak saklanır). Eskiden ad
 *  gönderilmiyordu → kayıtta iki telefon da `okhttp/4.12.0` (User-Agent) adıyla ayırt edilemiyordu (11-12 / 15-12). */
export function cihazAdi(): string {
  if (Platform.OS === "web") return i18n.t("ayarlar.eslesmisCihazlar.varsayilanAdTarayici");
  const c = (Platform as unknown as { constants?: { Brand?: unknown; Model?: unknown } }).constants ?? {};
  const ad = [c.Brand, c.Model]
    .filter((x): x is string => typeof x === "string" && !!x.trim())
    .map((x) => x.trim())
    .join(" ");
  return (ad || i18n.t("ayarlar.eslesmisCihazlar.varsayilanAd")).slice(0, 64);
}

/** `onReject` (BG82): cihaz YANIT VERDİ ama kabul etmedi — HTTP durumu nedeni ayırır (403 kod yanlış, 429 çok deneme …). Ağ hatasında çağrılmaz. */
export async function exchangeCodeForToken(base: string, code: string, onReject?: (status: number) => void): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    // D3.39 (B-6.1): eşleştirme kodu + dönen jeton düz-HTTP kapısından (genel http adrese ŞİFRESİZ gitmez).
    const res = await korunanFetch(`${toBase(base)}/api/auth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, ad: cihazAdi() }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) { // 403 yanlış kod / 429 throttle / 404 eski-backend
      onReject?.(res.status);
      return false;
    }
    const d = await res.json();
    if (d?.token) {
      await setStoredApiToken(String(d.token));
      // S-242.3 / TE-2: anahtar onu VEREN cihaza bağlanır (yeni backend `deviceId` döndürür; eskisi döndürmez → tek yuva davranışı)
      if (typeof d.deviceId === "string" && d.deviceId) await anahtariCihazaBagla(d.deviceId, String(d.token));
      // LE1 f: uzaktan kimlikle çözümleme sırrı (yeni backend verir; eskisi vermez → kimlik yolu kodla eşleştirmeye düşer)
      if (typeof d.eslestirmeSirri === "string" && d.eslestirmeSirri) await setStoredEslestirmeSirri(d.eslestirmeSirri);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** D3.47 · A-60 (sahip): CİHAZ KİMLİĞİYLE eşleşmede de erişim anahtarı ŞART. Eskiden kimlik yolu anahtarsız "bağlanıldı ✓"
 *  diyordu; uzaktan (tünel) sonraki her istek 401, WS 1008 alıyordu (İG-6.50). (1) Cihazla aynı ağdaysa anahtar cihazdan alınır
 *  (A-01: LAN güvenilir ağ). (2) Değilse saklı anahtar BU cihaza karşı sınanır: kimlik isteyen bir uçta (`/api/system/info`)
 *  YALNIZ 2xx anahtarın geçerli ya da cihazda kimlik zorunluluğunun kapalı olduğunu gösterir.
 *  ⚠️ D3I-A1.2: eskiden "401 değilse geçerli" sayılıyordu — hız sınırı (429; auth'tan ÖNCE koşar), auth katmanı arızası
 *  (503 / 500), 404 / 400 anahtar HİÇ denetlenmeden "bağlanıldı ✓" diyordu (backend'de ölçüldü). */
export async function kimlikYoluErisimi(base: string): Promise<boolean> {
  const b = toBase(base);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    try {
      const res = await korunanFetch(`${b}/api/auth/token`, { signal: ctrl.signal });
      if (res.ok) {
        const d = await res.json().catch(() => null);
        if (d?.token) { await setStoredApiToken(String(d.token)); return true; }
      }
    } finally {
      clearTimeout(t);
    }
  } catch {
    /* uzak (403) / eski backend (404) / ağ — saklı anahtarı sına */
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    try {
      const anahtar = serviceConfig.apiToken;
      const res = await korunanFetch(`${b}/api/system/info`, {
        headers: anahtar ? { "X-API-Key": anahtar } : {},
        signal: ctrl.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(t);
    }
  } catch {
    return false;
  }
}

/** /api/health doğrular; başarılıysa deviceId + (yerelse) api_token'ı saklar (uzaktan erişim için).
 *  requireDeviceId verilirse SADECE o cihaza bağlan (yanlış-cihaz koruması; oto-keşifte kullanılır).
 *  [5.9] kimligiKaydet:false → deviceId DİSKE YAZILMAZ: eşleştirme ön-probu token takasından
 *  ÖNCE koşar; yan etki takas düşse de kayıtlı kimliği B cihazına çeviriyordu (F3 delinmesi).
 *  Varsayılan true — keşif merdiveni basamakları kimliği yazmaya devam eder (kendini onarma). */
export async function checkHealth(
  addr: string,
  requireDeviceId?: string | null,
  secenekler?: { kimligiKaydet?: boolean; anahtarSec?: boolean; gecersiz?: () => boolean },
): Promise<boolean> {
  try {
    const base = toBase(addr);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch(`${base}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return false;
    const data = await res.json();
    // KESİN PEMF kimliği: 'status:online' TEK BAŞINA yetmez (router/NAS de döndürebilir) → service ŞART.
    if (data?.service !== "PEMF-Vet") return false;
    // YANLIŞ-CİHAZ KORUMASI: kayıtlı device_id varsa SADECE o cihaza bağlan (2-cihazlı klinikte
    // yanlış makineyi sürmek = tıbbi risk). requireDeviceId yoksa (ilk eşleşme / manuel) serbest.
    if (requireDeviceId && data?.deviceId && String(data.deviceId) !== requireDeviceId) return false;
    if (secenekler?.kimligiKaydet !== false) {
      if (data?.deviceId) {
        _saglikKimligi.set(base, String(data.deviceId));
        // R4-A.4: keşif merdiveni `anahtarSec: false` verir (seçim `apply`ta); öteki çağıranlar (Ayarlar, eşleştirme) eskisi gibi seçer.
        // INC-G1-9: merdiven KİMLİĞİ de yazmaz — kayıtlı kimlik + "otomatik eşleştirildi" bayrağı yalnız UYGULANAN adresin cihazı için
        // `apply`ta yazılır (eskiden yarışı kaybeden aday kayıtlı kimliği kendi kimliğine çeviriyordu: adres A, anahtar A, kimlik B).
        if (secenekler?.anahtarSec !== false) {
          await setStoredDeviceId(String(data.deviceId)).catch(/* istanbul ignore next -- SAVUNMA: setStoredDeviceId reddetmez (iç try / catch) */ () => {});
        }
      }
      // yerelse token sakla; uzaksa backend 403 → no-op. INC-E-17: keşif merdiveni neslini iletir — kaybeden adayın anahtarı YAZILMAZ.
      await provisionToken(base, secenekler?.gecersiz);
    }
    // [17. parti] kimligiKaydet:false = ön-prob TAMAMEN yan-etkisiz: kimlikle birlikte TOKEN da
    // yazılmaz (registry LAN adresi döndürürse takas düşse bile B'nin token'ı saklanırdı — F3
    // deliğinin token kardeşi; adversaryal inceleme bulgusu).
    return true;
  } catch {
    return false;
  }
}

/** Adresi uygula + kalıcılaştır. `updateServiceConfig` GEÇERSİZ adreste false döner; eskiden bu
 *  sonuç yok sayılıp adres yine de kaydediliyordu → "cihaz bulundu" denip trafik ESKİ adrese
 *  gitmeye devam ediyor, üstelik bozuk adres bir sonraki açılışa kalıyordu. */
async function apply(addr: string, gecersiz?: () => boolean, nesliArtir = false): Promise<boolean> {
  if (!servisTabanlariniCoz(addr)) {
    console.warn("Keşif: geçersiz adres biçimi, uygulanmadı:", addr);
    return false;
  }
  // INC-E-17 (E-G4b2 ek DÜŞÜK): hafif yoklamanın nesli adres UYGULANMAYA KARAR VERİLDİĞİ AN (halka okumasından ÖNCE) artar — eskiden apply
  // BİTİNCE artıyordu; arada (halka okuması + kalıcı kayıt beklemeleri) süren tam tur kendi adayını / anahtarını bu adresin üstüne yazabiliyordu.
  if (nesliArtir) _baglantiNesli += 1;
  // R4-A.4: anahtar YALNIZ uygulanan adresin cihazı için seçilir (eskiden sağlık denetiminde — uygulanmayacak aday da seçebiliyordu).
  // INC-G1-9: halka ÖNCE okunur, adres ve anahtar AYNI eşzamanlı adımda atanır — eskiden adres atanıp iki depolama beklemesinden SONRA
  // anahtar seçiliyordu; aradaki istek yeni cihaza ESKİ cihazın anahtarıyla gidiyor (401 → eşleştirme rehberi). Okuma sürerken başka
  // kaynak bağlandıysa (tam turun nesli eskidi) bu aday UYGULANMAZ.
  const kimlik = _saglikKimligi.get(toBase(addr));
  const anahtar = kimlik ? await halkadakiAnahtar(kimlik) : null;
  if (gecersiz?.()) return false;
  const yeniAnahtar = anahtar && anahtar !== serviceConfig.apiToken ? anahtar : null;
  updateServiceConfig(addr);
  if (yeniAnahtar) serviceConfig.apiToken = yeniAnahtar;
  await AsyncStorage.setItem(ADDR_KEY, addr).catch(() => {});
  if (kimlik) {
    if (yeniAnahtar) await setStoredApiToken(yeniAnahtar); // kalıcı kayıt (bellekteki değer yukarıda atandı)
    await setStoredDeviceId(kimlik, { anahtarSec: false });
    await eskiAnahtariGocEt(toBase(addr), kimlik);
    deviceConnected(kimlik); // BG90: keşif başka cihaza geçtiyse önceki cihazın kayıtları bırakılır
  }
  return true;
}

/** R4-A.4: sağlık denetiminde görülen cihaz kimliği (taban → kimlik); anahtar seçimi `apply`ta bununla yapılır. */
const _saglikKimligi = new Map<string, string>();
/** KRD-1: göçü denenmiş (cihaz, anahtar) çiftleri — geçersiz anahtar her yoklamada yeniden sınanmasın (401 fırtınası yok). */
const _gocDenendi = new Set<string>();

/** KRD-1 (sahip 21-12: "her güncellemede böyle mi olacak"): 2.4.2'ye geçişte eski TEK yuvadaki anahtar halkaya taşınmıyordu → iki
 *  cihazlı kullanıcı ikinciyle eşleşince ilkini kaybediyordu. Halka bu anahtarı bilmiyorsa (seçim halkadaki anahtarı zaten getirdi) BU cihaza karşı
 *  kimlik isteyen uçta sınanır; YALNIZ 2xx ise halkaya bu cihazın anahtarı olarak yazılır (kod istemeden göç). Başka cihaza bağlı
 *  anahtar taşınmaz; 401 / ağ hatası hiçbir şey yazmaz ve eşleştirme sinyali VERMEZ (sessiz). */
async function eskiAnahtariGocEt(base: string, kimlik: string): Promise<void> {
  const anahtar = serviceConfig.apiToken;
  if (!anahtar) return;
  const k = `${kimlik}\n${anahtar}`;
  if (_gocDenendi.has(k) || (await halkadaAnahtarVar(anahtar))) return;
  _gocDenendi.add(k);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    try {
      const res = await korunanFetch(`${base}/api/system/info`, { headers: { "X-API-Key": anahtar }, signal: ctrl.signal });
      if (res.ok) await anahtariCihazaBagla(kimlik, anahtar);
    } finally {
      clearTimeout(t);
    }
  } catch {
    /* ağ / düz-HTTP kapısı — göç bir sonraki çalıştırmada (bellek sıfırlanınca) yeniden denenir */
  }
}

/** Yalnız testler: keşif belleğini sıfırla. */
export function _kesifBellegiSifirla(): void {
  _saglikKimligi.clear();
  _gocDenendi.clear();
}

// ── 2. mDNS (aynı WiFi, sıfır-konfig) ───────────────────────────────────────
// BE 1: TEK UÇUŞ — hafif yoklama ile tam merdiven aynı anda tararsa yerel mDNS taraması birbirini durdurmasın; ikinci çağıran
// süren taramanın sonucunu alır.
let _mdnsInFlight: Promise<string | null> | null = null;
function discoverMdns(sureMs: number = MDNS_TIMEOUT_MS): Promise<string | null> {
  if (_mdnsInFlight) return _mdnsInFlight;
  _mdnsInFlight = _mdnsTara(sureMs).finally(() => {
    _mdnsInFlight = null;
  });
  return _mdnsInFlight;
}
async function _mdnsTara(sureMs: number): Promise<string | null> {
  if (Platform.OS === "web") return null;
  let Zeroconf: any;
  try {
    // @ts-ignore - opsiyonel native modül (yalnızca native platformda mevcut)
    Zeroconf = require("react-native-zeroconf").default;
  } catch {
    return null; // paket yoksa atla
  }
  return new Promise<string | null>((resolve) => {
    let done = false;
    let zc: any;
    const finish = (val: string | null) => {
      if (done) return;
      done = true;
      // AYRI try: eskiden ikisi aynı bloktaydı → `stop()` atarsa `removeDeviceListeners()` HİÇ
      // çalışmıyor ve 8 native dinleyici kalıcı olarak sızıyordu (7/24 açık kalan tıbbi cihazda
      // her keşif turunda birikir).
      try { zc?.stop?.(); } catch { /* ignore */ }
      try { zc?.removeDeviceListeners?.(); } catch { /* ignore */ }
      resolve(val);
    };
    try {
      zc = new Zeroconf();
      zc.on("resolved", (svc: any) => {
        const ip: string | undefined = (svc?.addresses || []).find(
          (a: string) => typeof a === "string" && a.includes(".") && !a.startsWith("169.254")
        );
        const port = svc?.port || 8000;
        if (ip) finish(`http://${ip}:${port}`);
      });
      zc.on("error", () => {});
      // Backend auto_discovery.py: _pemfvet._tcp.local. (port 8000)
      zc.scan("pemfvet", "tcp", "local.");
      setTimeout(() => finish(null), sureMs);
    } catch {
      finish(null);
    }
  });
}

// ── 3. Subnet tarama (mDNS fallback) — TAM /24 ──────────────────────────────
// KRİTİK FIX: eskiden yalnız SABİT host listesi [100,1,101,2,102,110,50,200,137] taranıyordu →
// backend DHCP ile ör. .40 alırsa BULUNAMIYORDU (mobil "otomatik bağlanmıyor" kök nedeni). Artık
// telefonun KENDİ alt-ağı (netinfo) + mevcut/yaygın alt-ağlarda TÜM /24 (1-254) paralel-parça taranır.
async function localSubnets(): Promise<string[]> {
  const subs: string[] = [];
  try {
    // @ts-ignore - opsiyonel native modül
    const NetInfo = require("@react-native-community/netinfo").default;
    const st = await NetInfo.fetch();
    const ip: string | undefined = st?.details?.ipAddress;
    if (ip && ip.includes(".")) {
      const p = ip.split(".");
      if (p.length === 4) subs.push(p.slice(0, 3).join("."));
    }
  } catch {}
  const cur = serviceConfig.apiBaseUrl.replace(/^https?:\/\//, "").split(":")[0];
  const cp = cur.split(".");
  if (cp.length === 4) subs.push(cp.slice(0, 3).join("."));
  subs.push("192.168.1", "192.168.0", "192.168.137");
  return subs.filter((v, i, a) => !!v && a.indexOf(v) === i);
}

/** Tarama sırasında bulunan aday — YAN ETKİSİZ. Kimlik/token yazımı KAZANAN adaya uygulanır. */
interface ProbeHit { ip: string; deviceId: string | null }

// YARIŞ (yan etkili paralel probe): `probeHost` eskiden yanıt veren HER host için setStoredDeviceId
// + provisionToken çağırıyordu ve tarama 40 host'u AYNI ANDA yokluyordu. İki PEMF cihazı olan bir
// klinikte ikisi de aynı parçada cevap verirse device_id ve api_token bir cihazdan, `Promise.
// allSettled` sonucundan seçilen bağlantı adresi ise DİĞERİNDEN olabiliyordu → uygulama A cihazına
// bağlanıp B cihazının token/kimliğini saklıyordu. Artık probe SALT-OKUR; yazma tek kazananda yapılır.
async function probeHost(ip: string, timeoutMs: number): Promise<ProbeHit | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`http://${ip}:8000/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const d = await res.json();
    if (d?.service !== "PEMF-Vet") return null; // KESİN PEMF (rastgele :8000 sunucusuna bağlanma)
    return { ip, deviceId: d?.deviceId ? String(d.deviceId) : null };
  } catch {
    return null;
  }
}

// KP-5 C9 (Y242 ölü kod): `gecersiz`in varsayılan değeri hiç kullanılmıyordu (tek çağıran her zaman verir) → zorunlu parametre; davranış AYNI.
async function discoverSubnet(requireDeviceId: string | null | undefined, gecersiz: () => boolean): Promise<string | null> {
  // Web'de tarayıcı keyfi IP'lere health bağlantısı yapamaz (CORS) → atla; web'de origin zaten doğru.
  if (Platform.OS === "web") return null;
  // NOT: WiFi denetimiyle (NetInfo `type`) ATLANMAZ — KP-3 (Y242): kullanılmayan `_isOnWifi` yardımcısı silindi; açılışta NetInfo henüz hazır değilken false dönüp aynı-WiFi yerel
  // keşfini KIRIYORDU (regresyon). Subnet farklı ağda zaten EN SON denendiğinden (remote'tan sonra)
  // ekstra maliyet sadece remote da başarısızken oluşur — kabul edilebilir.
  const subs = await localSubnets();
  // Yaygın hostlar ÖNCE (hızlı isabet, .40 dahil), sonra kalan TÜM /24 (DHCP IP herhangi biri olabilir).
  const priority = [1, 100, 2, 101, 102, 110, 50, 200, 137, 40, 10, 20, 30, 254];
  const order: number[] = [...priority];
  for (let h = 2; h <= 254; h++) if (!priority.includes(h)) order.push(h);
  for (const sub of subs) {
    for (let i = 0; i < order.length; i += 40) {
      if (gecersiz()) return null; // BE 1: hafif yoklama bu arada bağladı → uzun taramayı (pil / ağ) sürdürme
      const chunk = order.slice(i, i + 40);
      const results = await Promise.allSettled(chunk.map((h) => probeHost(`${sub}.${h}`, 1200)));
      const hits: ProbeHit[] = results
        .filter((r): r is PromiseFulfilledResult<ProbeHit | null> => r.status === "fulfilled")
        .map((r) => r.value)
        .filter((v): v is ProbeHit => v !== null);
      if (hits.length === 0) continue;
      // INC-E-14 (INC-G1-9'un alt ağ yarısı): parça yanıt beklerken hafif yoklama bağladıysa kazanan UYGULANMAZ → yan etkisi de (anahtar
      // isteği) yok. Kimlik zaten yalnız `apply`ta yazılır (kapı: discovery.INCG19 "alt ağ yarışı").
      if (gecersiz()) return null;
      // Kayıtlı cihaz varsa ONU tercih et (çok cihazlı klinikte yanlış makineyi sürmemek için);
      // yoksa ilk bulunanı al. Yan etkiler (device_id + token) YALNIZ kazanana uygulanır.
      const winner = (requireDeviceId && hits.find((h) => h.deviceId === requireDeviceId)) || hits[0];
      if (hits.length > 1) {
        console.warn(`Keşif: ${hits.length} PEMF cihazı bulundu, ${winner.ip} seçildi.`);
      }
      const base = `http://${winner.ip}:8000`;
      // R4-A.4 + INC-G1-9: anahtar da kimlik de `apply`ta (yalnız uygulanırsa) yazılır.
      if (winner.deviceId) _saglikKimligi.set(base, winner.deviceId);
      await provisionToken(base, gecersiz); // yerel bulundu → token sakla (uzaktan erişim için; nesil eskidiyse YAZMAZ)
      return base;
    }
  }
  return null;
}

// ── 4. Supabase remote (farklı WiFi, QR YOK) ────────────────────────────────
async function discoverRemote(): Promise<string | null> {
  const id = await getStoredDeviceId();
  if (id) {
    const url = await getRemoteUrlForDevice(id);
    if (url && (await checkHealth(url, id, { anahtarSec: false }))) return url;
  }
  // GÜVENLİK: device_id yoksa kodsuz/kimliksiz OTOMATİK eşleştirme YAPMA
  // (cross-tenant yanlış-bağlanma riski). Eşleştirme yalnız açık kod/kimlik ile.
  return null;
}

/**
 * Tam keşif merdiveni. Çalışan adresi config'e uygular + döndürür (yoksa null).
 */
/** AYNI-WiFi LAN ÖNCELİĞİ (kök-neden fix). Bağlanılan adres TÜNEL/uzak ise, cihazın /api/health'ten
 *  dönen `localIp`'sini telefondan DOĞRUDAN dener; ulaşılıyorsa LAN'a GEÇER.
 *
 *  NEDEN: Keşif merdiveni (mDNS başarısızsa) remote-tüneli subnet-taramasından ÖNCE bağlıyordu →
 *  telefon aynı WiFi'de cihaza HTTP ile ulaşabildiği hâlde TÜNEL üzerinden bağlanıp orada kalıyordu.
 *  Tünel auth-ister (reinstall api_token'ı değişince app'in bayat token'ı → 401); LAN ise auth-MUAF.
 *  localIp-yükseltmesi hem "aynı-WiFi'de otomatik bağlanmıyor" hem "uzaktan bağlanıyor ama 401" kökünü
 *  çözer + checkHealth(lan) provisionToken ile GÜNCEL token'ı çeker (bayat-token'ı tazeler). */
/** D3.17: tünelden gelen `localIp` LAN'a yükseltilebilir mi — nokta-dörtlü özel ağ (tek kaynak `isPrivateHost`), döngü DEĞİL. */
export function lanYukseltmesiUygunMu(ip: string): boolean {
  const o = ipv4Oktetleri(ip);
  return !!o && o[0] !== 127 && isPrivateHost(String(ip).trim());
}

async function preferLanIfReachable(result: DiscoveryResult | null): Promise<DiscoveryResult | null> {
  if (!result) return result;
  if (Platform.OS === "web") return result; // web origin zaten doğru
  if (isPrivateHost(hostOf(result.address))) return result; // zaten LAN → yükseltme gereksiz
  // INC-E-17: yükseltme sürerken hafif yoklama bağladıysa LAN adayı ne anahtar yazar ne uygulanır (iki kaynak WS hedefini çırpındırmaz).
  const nesil = _baglantiNesli;
  const gecersiz = () => _baglantiNesli !== nesil;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch(`${toBase(result.address)}/api/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return result;
    const d = await res.json();
    const lan: string | undefined = d?.localIp;
    // ⚠️ D3.17 (B-6.3): LAN yükseltmesi TEK kaynaktan (`isPrivateHost`) — eskiden kendi ön-ek regex'i `10.evil.com`'u LAN sayıp
    // adresi + jetonu kalıcı değiştirebiliyordu.
    if (lan && lanYukseltmesiUygunMu(lan)) {
      const lanAddr = `http://${lan}:8000`;
      // Telefon aynı-WiFi'de mi? checkHealth GERÇEK LAN erişimini dener + (yerelse) güncel token'ı saklar.
      if (await checkHealth(lanAddr, undefined, { anahtarSec: false, gecersiz })) {
        if (await apply(lanAddr, gecersiz)) return { address: lanAddr, source: "subnet" };
      }
    }
  } catch {
    /* ulaşılamadı → tünel adresinde kal (farklı WiFi) */
  }
  return result;
}

// BE 1: hafif yoklamanın her başarılı uygulaması nesli artırır. Süren TAM tur kendi neslini taşır; nesil değiştiyse (hafif yoklama
// bu arada bağladı) adres UYGULAMAZ ve alt ağ taramasını keser — iki kaynak WS hedefini çırpındırmasın (aşağıdaki ORTA fix ilkesi).
let _baglantiNesli = 0;

let _hafifInFlight: Promise<DiscoveryResult | null> | null = null;
/** BE 1(b): bağlantı yokken ucuz yoklama — kayıtlı adres (LAN'da kimliksiz, tünelde device_id şartı AYNEN) ile kısa mDNS AYNI
 *  ANDA. Uzak (Supabase) ve /24 taraması YOK (seyrek, tam merdivende). Web'de koşmaz (köken doğru kaynaktır). Tek uçuş. */
function hafifYokla(): Promise<DiscoveryResult | null> {
  if (Platform.OS === "web") return Promise.resolve(null);
  if (_hafifInFlight) return _hafifInFlight;
  _hafifInFlight = _hafifYoklaImpl().finally(() => {
    _hafifInFlight = null;
  });
  return _hafifInFlight;
}
async function _hafifYoklaImpl(): Promise<DiscoveryResult | null> {
  const mdns = discoverMdns(HAFIF_MDNS_MS).catch(/* istanbul ignore next -- SAVUNMA: discoverMdns reddetmez (tarama her yolda çözülür) */ () => null);
  try {
    const saved = (await AsyncStorage.getItem(ADDR_KEY)) || (await AsyncStorage.getItem("@pemf_server_ip"));
    if (saved) {
      const requireId = isPrivateHost(hostOf(saved)) ? null : await getStoredDeviceId();
      if ((await checkHealth(saved, requireId, { anahtarSec: false })) && (await apply(saved, undefined, true))) {
        return { address: saved, source: "saved" };
      }
    }
  } catch {
    /* mDNS'e düş */
  }
  const m = await mdns;
  if (m && (await checkHealth(m, undefined, { anahtarSec: false })) && (await apply(m, undefined, true))) {
    return { address: m, source: "mdns" };
  }
  return null;
}

/** BE 1(a): kayıtlı ÖZEL ağ (LAN) adresini sağlık denetimi BEKLEMEDEN uygula — PC kapalıyken açılan telefonun soketi ilk andan
 *  PC'yi arasın (eskiden 127.0.0.1). Tünel / https adres burada UYGULANMAZ: device_id şartı merdivenin sağlık denetiminde (bayat
 *  trycloudflare adresi başka kiracıya atanabilir). Web'de koşmaz. */
async function kayitliAdresiHemenUygula(): Promise<DiscoveryResult | null> {
  if (Platform.OS === "web") return null;
  try {
    const saved = (await AsyncStorage.getItem(ADDR_KEY)) || (await AsyncStorage.getItem("@pemf_server_ip"));
    if (!saved || !isPrivateHost(hostOf(saved))) return null;
    if (!updateServiceConfig(saved)) return null;
    return { address: saved, source: "saved" };
  } catch {
    return null;
  }
}

let _discoverInFlight: Promise<DiscoveryResult | null> | null = null;
// ORTA fix: örtüşen keşif FIRTINASINI önle — WS düşünce onNeedRediscovery HER başarısızlıkta çağrılıyor;
// önceki uzun (~70sn) subnet taraması bitmeden yenisi başlıyordu (80+ eşzamanlı fetch + yarışlı apply/
// AsyncStorage yazımı → WS hedefi çırpınıyordu). Aynı anda TEK keşif; ikinci çağrı mevcut Promise'i döndürür.
export function discoverBackend(kip: KesifKipi = "tam"): Promise<DiscoveryResult | null> {
  if (kip === "hafif") return hafifYokla();
  if (kip === "kayitliHemen") return kayitliAdresiHemenUygula();
  if (_discoverInFlight) return _discoverInFlight;
  // Sonuç TÜNEL ise LAN'a yükselt (aynı-WiFi önceliği) → tünel-401 + LAN-gölgeleme kök çözümü.
  _discoverInFlight = _discoverBackendImpl()
    .then(preferLanIfReachable)
    .finally(() => { _discoverInFlight = null; });
  return _discoverInFlight;
}
async function _discoverBackendImpl(): Promise<DiscoveryResult | null> {
  const nesil = _baglantiNesli;
  const gecersiz = () => _baglantiNesli !== nesil; // BE 1: hafif yoklama bu tur sürerken bağladı
  // Web: origin zaten doğru kaynaktır.
  if (Platform.OS === "web") {
    const origin = serviceConfig.apiBaseUrl.replace("/api", "");
    if (await checkHealth(origin)) return { address: origin, source: "current" };
  }

  // NOT: Oto-keşifte device_id EŞLEŞTİRMESİ YAPILMAZ. Saklanan device_id bayat/yanlış olabiliyordu
  // (allowBackup ile reinstall'da geri yüklenen ESKİ id; ya da çok-arabirimli MAC'te getnode() farkı) →
  // eşleşmeme yüzünden LAN'daki GERÇEK cihaz reddedilip "Çevrimdışı" kalıyordu (regresyon, logcat
  // ile kanıtlandı: probe .40'ı buldu ama id farkı yüzünden reddetti). Artık LAN'daki herhangi
  // "PEMF-Vet" cihazına bağlanır + bulunan GERÇEK id'yi saklar (kendi kendini onarır). Çok-cihazlı
  // klinik için elle kod/kimlik girişi var.

  // 1) Kayıtlı adres (en hızlı)
  try {
    const saved =
      (await AsyncStorage.getItem(ADDR_KEY)) || (await AsyncStorage.getItem("@pemf_server_ip"));
    if (saved) {
      // YÜKSEK fix: LAN IP'de device_id GEVŞEK kalsın (yukarıdaki regresyon: bayat id gerçek LAN cihazını
      // reddediyordu). Ama TÜNEL/https adreste device_id ŞART: bayat trycloudflare URL'si BAŞKA kiracıya
      // atanabilir → yanlışlıkla başka kliniğin cihazına + BAŞKA HASTANIN verisine bağlanma riski.
      // Ankor/tip hatası: bu regex hostname'lere de uyuyordu → `https://10.evil.com` "LAN" sayılıp
      // TÜNEL için ZORUNLU olan device_id kontrolünü atlatabiliyordu. Gerçek IP kontrolü kullan.
      const isLan = isPrivateHost(hostOf(saved));
      const requireId = isLan ? null : await getStoredDeviceId();
      if (await checkHealth(saved, requireId, { anahtarSec: false, gecersiz })) {
        if (!gecersiz() && (await apply(saved, gecersiz))) return { address: saved, source: "saved" };
      }
    }
  } catch {}
  if (gecersiz()) return null;

  // 2) mDNS (aynı WiFi, sıfır-konfig — varsa anında bulur)
  const m = await discoverMdns();
  // INC-G1-9: mDNS taraması sürerken başka kaynak bağlandıysa aday sağlıktan da GEÇİRİLMEZ (yan etkili yoklama yok).
  if (m && !gecersiz() && (await checkHealth(m, undefined, { anahtarSec: false, gecersiz })) && !gecersiz() && (await apply(m, gecersiz))) {
    return { address: m, source: "mdns" };
  }
  if (gecersiz()) return null;

  // 3) UZAKTAN (farklı WiFi): kayıtlı device_id ile Supabase tünel URL → subnet'ten ÖNCE
  //    (farklı ağda tam /24 subnet ~sn boşa harcıyordu; remote orada hızlı bağlar).
  const r = await discoverRemote();
  if (r && !gecersiz() && (await apply(r, gecersiz))) return { address: r, source: "remote" };
  if (gecersiz()) return null;

  // 4) Subnet tarama — HER ZAMAN son çare. Aynı WiFi'de mDNS başarısızsa cihazı bulan KANITLI yol.
  // KP-7 · sahip kararı (17-11, seçenek a): KAYITLI cihaz kimliği taramaya GEÇİRİLİR — aynı ağda birden çok PEMF yanıt verirse
  // kayıtlı olan seçilir; kayıtlı cihaz yanıt vermezse ilk bulunan (eski davranış). Eskiden `undefined` geçiyordu: tercih kolu hiç
  // çalışmıyor, ilk yanıt veren seçilip kayıtlı kimlik onunla DEĞİŞİYORDU (yanlış makineyi sürme riski).
  const s = await discoverSubnet(await getStoredDeviceId(), gecersiz);
  if (s && !gecersiz() && (await apply(s, gecersiz))) return { address: s, source: "subnet" };

  return null;
}
