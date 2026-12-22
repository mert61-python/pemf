// Author: mertaygn, cglrgrkn
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// Cihaz kimliği — ilk LAN bağlantısında /api/health'ten yakalanır, saklanır;
// sonra farklı ağda Supabase 'devices' tablosundan güncel tunnel_url'i bulmak için
// kullanılır (TEMASSIZ uzaktan erişim, QR'sız).
const DEVICE_ID_KEY = "@pemf_device_id";
// Oto-eşleştirme görünür onayı (#11): yeni/değişen device_id geldiğinde bu bayrak
// yazılır; AppShell mount'ta okuyup "Cihaz otomatik eşleştirildi" toast'ı gösterir.
const JUST_PAIRED_KEY = "@pemf_just_paired";
/** `anahtarSec: false` (R4-A.4): kimlik yazılır ama halkadan anahtar SEÇİLMEZ — keşif, adresi UYGULADIKTAN sonra seçer (`discovery.apply`);
 *  uygulanmayacak bir adayın (yarışı kaybeden tam tur) sağlık denetimi bağlı cihazın anahtarını değiştirmesin. */
export async function setStoredDeviceId(id: string, secenek?: { anahtarSec?: boolean }): Promise<void> {
  try {
    if (!id) return;
    // YENİ eşleşme: saklanan ESKİ id'den farklıysa (ilk kez veya değişince) bayrağı yaz.
    const prev = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (prev !== id) await AsyncStorage.setItem(JUST_PAIRED_KEY, id);
    await AsyncStorage.setItem(DEVICE_ID_KEY, id);
  } catch {
    /* ignore */
  }
  // S-242.3 / TE-2: bağlanılan cihaz doğrulandı → halkada O cihazın anahtarı varsa o kullanılır.
  if (secenek?.anahtarSec !== false) await cihazinAnahtariniSec(id);
}

// S-242.3 / TE-2 (kök, tezgâh 15-12): ANAHTAR HALKASI — cihaz kimliği → o cihazın eşleştirme anahtarı. Eskiden TEK yuva vardı: telefon B
// cihazıyla eşleşince A'nın anahtarı eziliyor, A'ya dönünce her istek 401 "eşleştirilmemiş" alıyordu (09-12 LattePanda eşleşmesi → 11-12
// PC 401 → 12:01 PC eşleşmesi → 15-12 LattePanda 401; ne paket güncellemesi ne backend anahtarı geçersiz kılmıştı). Anahtar onu VEREN
// cihazın kimliğine bağlanır (takas yanıtının `deviceId`si); bağlanılan cihaz doğrulanınca (`setStoredDeviceId`) o cihazın anahtarı
// seçilir. Cihaz halkada yoksa (eski eşleşme / eski backend) davranış ESKİSİ gibi (tek yuva). Hangi cihaza bağlanıldığını DEĞİŞTİRMEZ —
// yalnız doğrulanmış cihaza onun anahtarını verir (yanlış-cihaz koruması AYNEN).
const ANAHTAR_HALKASI_KEY = "pemf_anahtar_halkasi"; // SecureStore ('@' yasak); web'de AsyncStorage "@" önekiyle
const HALKA_AZAMI = 16;
async function _halkaOku(): Promise<Record<string, string>> {
  try {
    const ham =
      Platform.OS === "web"
        ? await AsyncStorage.getItem("@" + ANAHTAR_HALKASI_KEY)
        : await SecureStore.getItemAsync(ANAHTAR_HALKASI_KEY);
    const h = ham ? JSON.parse(ham) : {};
    return h && typeof h === "object" && !Array.isArray(h) ? (h as Record<string, string>) : {};
  } catch {
    return {}; // bozuk / okunamayan halka → tek yuva davranışı
  }
}
/** Takasla alınan anahtarı VEREN cihaza bağla (en yeni sonda; en eski girdiler `HALKA_AZAMI`yı aşınca düşer). */
export async function anahtariCihazaBagla(deviceId: string, token: string): Promise<void> {
  if (!deviceId || !token) return;
  try {
    const h = await _halkaOku();
    delete h[deviceId];
    h[deviceId] = token;
    const girdiler = Object.entries(h).slice(-HALKA_AZAMI);
    const ham = JSON.stringify(Object.fromEntries(girdiler));
    if (Platform.OS === "web") await AsyncStorage.setItem("@" + ANAHTAR_HALKASI_KEY, ham);
    else await SecureStore.setItemAsync(ANAHTAR_HALKASI_KEY, ham);
  } catch {
    /* saklanamazsa tek yuva davranışı (bugünkü) */
  }
}
/** INC-G1-9: cihazın halkadaki anahtarı (YALNIZ okur, uygulamaz); yoksa null. Keşif bunu adresi atamadan ÖNCE okur ki adres ve anahtar
 *  AYNI eşzamanlı adımda atansın (`discovery.apply`). */
export async function halkadakiAnahtar(deviceId: string): Promise<string | null> {
  if (!deviceId) return null;
  const anahtar = (await _halkaOku())[deviceId];
  return typeof anahtar === "string" && anahtar ? anahtar : null;
}
/** Doğrulanmış cihazın halkadaki anahtarı geçerli anahtardan farklıysa onu seç. Dönüş: anahtar değişti mi. */
export async function cihazinAnahtariniSec(deviceId: string): Promise<boolean> {
  const anahtar = await halkadakiAnahtar(deviceId);
  if (!anahtar || anahtar === serviceConfig.apiToken) return false;
  await setStoredApiToken(anahtar);
  return true;
}
/** KRD-1: bu anahtar halkada (herhangi bir cihaza bağlı) var mı? Varsa eski tek yuvanın göçü gerekmez: ya bağlanılan cihazın kendi
 *  anahtarıdır (seçim onu zaten getirdi) ya BAŞKA cihazınkidir — başkasınınkini bu cihaza bağlamak yanlış-cihaz olur. */
export async function halkadaAnahtarVar(token: string): Promise<boolean> {
  return Object.values(await _halkaOku()).includes(token);
}
/** LE1 f (istem 68 · canlı denetim S1): kodla eşleştirmede cihazın verdiği EŞLEŞTİRME SIRRI — uzaktan KİMLİKLE çözümlemede
 *  (`resolve_device(p_device_id, p_sir)`) gösterilir. Cihazın bulut sırrı DEĞİLDİR. Okunamazsa / yoksa null (kimlik yolu kodla
 *  eşleştirmeye düşer). */
const ESLESTIRME_SIRRI_KEY = "@pemf_eslestirme_sirri";
export async function setStoredEslestirmeSirri(sir: string): Promise<void> {
  try {
    await AsyncStorage.setItem(ESLESTIRME_SIRRI_KEY, sir);
  } catch {
    /* saklanamazsa uzaktan kimlik yolu kodla eşleştirmeye düşer */
  }
}
export async function getStoredEslestirmeSirri(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(ESLESTIRME_SIRRI_KEY);
  } catch {
    return null;
  }
}

export async function getStoredDeviceId(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(DEVICE_ID_KEY);
  } catch {
    return null;
  }
}

function getRuntimeBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/$/, "");
  }
  return "http://127.0.0.1:8000";
}

function toWebSocketUrl(baseUrl: string): string {
  if (baseUrl.startsWith("https://")) {
    return baseUrl.replace(/^https:\/\//, "wss://") + "/ws";
  }
  return baseUrl.replace(/^http:\/\//, "ws://") + "/ws";
}

const runtimeBaseUrl = getRuntimeBaseUrl();

export let serviceConfig = {
  // REST API — FastAPI server (port 8000) — Tek port mimarisi
  apiBaseUrl: process.env.EXPO_PUBLIC_PEMF_API_BASE_URL ?? `${runtimeBaseUrl}/api`,
  // WebSocket — Artık FastAPI port 8000 üzerinden (5050 devre dışı)
  websocketUrl: process.env.EXPO_PUBLIC_PEMF_WS_URL ?? toWebSocketUrl(runtimeBaseUrl),
  // HTTP snapshot fallback
  bridgeBaseUrl: process.env.EXPO_PUBLIC_PEMF_BRIDGE_URL ?? `${runtimeBaseUrl}/api`,
  // Cihaz API token'ı — backend PEMF_REQUIRE_AUTH=1 iken zorunlu. Boşsa gönderilmez (auth kapalı = değişiklik yok).
  apiToken: process.env.EXPO_PUBLIC_PEMF_API_TOKEN ?? "",
};

const API_TOKEN_KEY = "@pemf_api_token";        // eski AsyncStorage anahtarı (web + migrasyon kaynağı)
const API_TOKEN_SECURE_KEY = "pemf_api_token";  // SecureStore anahtarı ('@' yasak)

// audit B-10.2: API token native'de SecureStore (iOS Keychain / Android Keystore) — eskiden
// AsyncStorage'da DÜZ-METİNDİ. Web'de SecureStore yok → AsyncStorage (tarayıcı-yerel, geriye uyumlu).
async function _secureSetToken(token: string): Promise<void> {
  if (Platform.OS === "web") {
    if (token) await AsyncStorage.setItem(API_TOKEN_KEY, token);
    else await AsyncStorage.removeItem(API_TOKEN_KEY);
    return;
  }
  if (token) await SecureStore.setItemAsync(API_TOKEN_SECURE_KEY, token);
  else await SecureStore.deleteItemAsync(API_TOKEN_SECURE_KEY);
}
async function _secureGetToken(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(API_TOKEN_KEY);
  const s = await SecureStore.getItemAsync(API_TOKEN_SECURE_KEY);
  if (s) return s;
  // MİGRASYON: eski kurulumlarda token AsyncStorage'daydı → SecureStore'a taşı, düz-metini sil.
  const legacy = await AsyncStorage.getItem(API_TOKEN_KEY);
  if (legacy) {
    try {
      await SecureStore.setItemAsync(API_TOKEN_SECURE_KEY, legacy);
      await AsyncStorage.removeItem(API_TOKEN_KEY);
    } catch {
      /* ignore */
    }
    return legacy;
  }
  return null;
}

export async function setStoredApiToken(token: string): Promise<void> {
  try {
    serviceConfig.apiToken = token || "";
    await _secureSetToken(token || "");
  } catch {
    /* ignore */
  }
}
export async function loadStoredApiToken(): Promise<void> {
  try {
    const t = await _secureGetToken();
    if (t) serviceConfig.apiToken = t;
  } catch {
    /* ignore */
  }
}

/**
 * Adresten REST/WS tabanlarını HESAPLAR ama UYGULAMAZ; geçersizse `null`.
 * `updateServiceConfig` ile eşleştirme (`pairing.cihazaBaglan`) AYNI kuralı kullanır: eşleştirme
 * adresi önce yalnız doğrular, oturum içi bağlantıyı ancak kod takası başarılı olunca değiştirir
 * (A-52 / İG-6.3 — reddedilen kodda bağlantı ÖNCEKİ cihazda kalır).
 */
export function servisTabanlariniCoz(
  serverAddress: string,
): { apiBaseUrl: string; websocketUrl: string; bridgeBaseUrl: string } | null {
  let apiBase: string;
  let wsBase: string;

  // #63: trim + temel doğrulama — kullanıcı-girdisi adres trim'siz/doğrulamasız base-URL'e
  // çevriliyordu. Boş/geçersiz ise null → `updateServiceConfig` ayarı DEĞİŞTİRMEDEN false döner
  // (çağıran kullanıcıya hata gösterir).
  const addr = (serverAddress || "").trim();
  if (!addr) return null;

  // Cloudflare/ngrok tünelleri genelde https ile başlar. Local IP'ler http veya düz IP olabilir.
  // Eğer düz IP veya hostname verilmişse (örn: 192.168.1.147), varsayılan olarak http ve 8000 portunu ekle.
  let baseUrl = addr;
  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
    baseUrl = `http://${baseUrl}:8000`;
  }

  // Sondaki '/' işaretini kaldır (varsa)
  baseUrl = baseUrl.replace(/\/$/, "");

  // TÜM authority (host[:port]) geçerli karakterlerden oluşmalı — PATH/slash İÇERMESİN (aksi halde
  // "192.168.1.1/evil" → "http://192.168.1.1/evil:8000" bozuk base URL üretilirdi). Boşluk/kontrol/
  // kaçış da yasak. Hassas Bearer ayrıca apiClient.isSafeBackendBase ile https/RFC1918-taban'a geçitli.
  const _authority = baseUrl.replace(/^https?:\/\//, "");
  if (!_authority || !/^[A-Za-z0-9._:-]+$/.test(_authority)) return null;

  // URL'i oluştur
  apiBase = `${baseUrl}/api`;

  // WebSocket URL'ini http(s) protokolüne göre dinamik oluştur
  if (baseUrl.startsWith("https://")) {
    wsBase = baseUrl.replace(/^https:\/\//, "wss://") + "/ws";
  } else {
    wsBase = baseUrl.replace(/^http:\/\//, "ws://") + "/ws";
  }

  return { apiBaseUrl: apiBase, websocketUrl: wsBase, bridgeBaseUrl: apiBase };
}

/**
 * Yerel IP veya Cloudflare tünel URL'si ile tüm ayarları günceller.
 * Tünel URL'si http/https veya doğrudan IP olabilir.
 * Örn: "192.168.1.147" veya "https://abcd-xyz.trycloudflare.com"
 */
export const updateServiceConfig = (serverAddress: string): boolean => {
  const tabanlar = servisTabanlariniCoz(serverAddress);
  if (!tabanlar) return false;

  serviceConfig = {
    ...tabanlar,
    apiToken: serviceConfig.apiToken || "",
  };
  return true;
};

// ⚠️ KALICI İSTEMCİ KİMLİĞİ (denetim 2026-08-17). AI Pro otonom seansının SAHİBİNİ ayırt etmek
// için gerekiyor: panelini yalnızca GÖRÜNTÜLEYEN ikinci istemci, sekmeden çıkınca başkasının
// süren tedavisini durduruyordu. Kimlik sayfa yenilemesinde ve uygulama yeniden başlatmasında
// AYNI kalır; aynı istemcinin iki sekmesi AYNI kimliği paylaşır (istenen: kendi seansını durdurabilir).
// ⚠️ Bu bir YETKİ belirteci DEĞİL — yalnız "durdurmayı BASTIR" kararında kullanılır.
const CLIENT_ID_KEY = "@pemf_client_instance_id";
let _clientId: string | null = null;

export async function getClientInstanceId(): Promise<string> {
  if (_clientId) return _clientId;
  try {
    let v = await AsyncStorage.getItem(CLIENT_ID_KEY);
    if (!v) {
      v = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      await AsyncStorage.setItem(CLIENT_ID_KEY, v);
    }
    _clientId = v;
  } catch {
    // Depo erişilemezse oturum-ömürlü kimlik: en kötü sonuç, sayfa yenilemesinden sonra kendi
    // seansını "başkasının" sanıp unmount'ta durdurmaması — güvenli yön (bobin başsız kalmaz,
    // çünkü operatör açık "Durdur"a basabilir ve ACİL DURDUR her zaman erişilebilir).
    _clientId = `c${Math.random().toString(36).slice(2, 10)}`;
  }
  return _clientId;
}
