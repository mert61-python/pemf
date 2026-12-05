// Author: mertaygn, cglrgrkn
/**
 * GI3 GB-A4 (DÜŞÜK) — KULLANICI BİLGİSİ (`kullanıcı:parola@`) içeren adres "özel ağ" SAYILMAZ, REDDEDİLİR.
 * ==================================================================================================================================
 * ÖLÇÜLEN KUSUR (uç 3e4ae26d, GB1 node sondası `duz_http_kapisi_sonda.js`): `http://192.168.1.5:1@evil.example:8000`'in GERÇEK host'u
 * `evil.example` (WHATWG URL / OkHttp: `@`'den önceki kısım kullanıcı bilgisi), ama
 *  - `duzHttpKapisi.isCleartextAllowed` host'u `([^/:]+)` ile ilk `:`'ye kadar okuyup `192.168.1.5` görüyordu → düz HTTP İZİNLİ
 *    (jeton / eşleştirme kodu şifresiz GENEL adrese gidebiliyordu);
 *  - `discovery.hostOf` aynı biçimde `192.168.1.5` döndürüyordu → kayıtlı adres "LAN" sayılıp tünel / genel adres için ZORUNLU cihaz
 *    kimliği denetimi atlanıyor, yabancı uç kimliği (deviceId) yerel kimliğin ÜSTÜNE yazılıyordu.
 * Düzeltme: adresin yetki kısmında (şema sonrası, ilk `/ ? #`'ye kadar) `@` varsa düz-HTTP kapısı REDDEDER (şema fark etmez); keşifte host
 * boş sayılır → özel ağ DEĞİL. Yol / sorgu içindeki `@` yetki kısmı değildir (karşıt kollar).
 * SAHTE (en alt kat): `global.fetch` (URL tablosu), `deviceRegistry` (Supabase). GERÇEK: duzHttpKapisi, discovery, config, AsyncStorage
 * (jest.setup bellek sahtesi).
 */
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import {
  GuvensizBaglantiHatasi,
  isCleartextAllowed,
  korunanFetch,
  kullaniciBilgisiVar,
  soketAdresiGuvenliMi,
} from "@/services/duzHttpKapisi";
import { discoverBackend } from "@/services/discovery";
import { getStoredDeviceId, setStoredDeviceId } from "@/services/config";

const ZEHIRLI = "http://192.168.1.5:1@evil.example:8000";

let istekler: string[] = [];
let tablo: Record<string, [number, unknown]> = {};
const ilkOS = Platform.OS;

beforeEach(async () => {
  istekler = [];
  tablo = {};
  await AsyncStorage.clear();
  (Platform as { OS: string }).OS = "android";
  global.fetch = jest.fn((u: unknown) => {
    istekler.push(String(u));
    const y = tablo[String(u)];
    if (!y) return Promise.reject(new TypeError("Network request failed"));
    return Promise.resolve({ ok: y[0] >= 200 && y[0] < 300, status: y[0], json: async () => y[1] });
  }) as unknown as typeof fetch;
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  (Platform as { OS: string }).OS = ilkOS;
});

describe("düz-HTTP kapısı (isCleartextAllowed / soketAdresiGuvenliMi / korunanFetch)", () => {
  it("KIRMIZI (GB-A4): yetki kısmında kullanıcı bilgisi olan adres REDDEDİLİR (özel ağ IP'si ile başlasa da)", () => {
    expect(new URL(ZEHIRLI).hostname).toBe("evil.example"); // aparat: gerçek host BAŞKA
    expect(isCleartextAllowed(ZEHIRLI)).toBe(false);
    expect(isCleartextAllowed(`${ZEHIRLI}/api/auth/token`)).toBe(false);
    expect(isCleartextAllowed("http://10.0.0.2:x@203.0.113.9")).toBe(false);
    expect(isCleartextAllowed("http://localhost:1@evil.example/api")).toBe(false);
    expect(isCleartextAllowed("HTTP://192.168.1.5:1@evil.example:8000")).toBe(false);
    // https'te de kullanıcı bilgisi KABUL EDİLMEZ (uygulamanın hiçbir meşru adresi taşımaz; tek kural)
    expect(isCleartextAllowed("https://kullanici:parola@abc.trycloudflare.com")).toBe(false);
    expect(soketAdresiGuvenliMi("ws://192.168.1.5:1@evil.example:8000/ws?token=T")).toBe(false);
  });

  it("kullaniciBilgisiVar: yalnız YETKİ kısmına bakar (şemasız adres dahil); boş / tanımsız → yok", () => {
    expect(kullaniciBilgisiVar(ZEHIRLI)).toBe(true);
    expect(kullaniciBilgisiVar("kullanici@192.168.1.5")).toBe(true);
    expect(kullaniciBilgisiVar("wss://a:b@abc.trycloudflare.com/ws")).toBe(true);
    expect(kullaniciBilgisiVar("192.168.1.5:8000")).toBe(false);
    expect(kullaniciBilgisiVar("http://192.168.1.5/a@b")).toBe(false);
    expect(kullaniciBilgisiVar("http://192.168.1.5?a@b")).toBe(false);
    expect(kullaniciBilgisiVar("http://192.168.1.5#a@b")).toBe(false);
    expect(kullaniciBilgisiVar("")).toBe(false);
    expect(kullaniciBilgisiVar(undefined as unknown as string)).toBe(false);
    expect(isCleartextAllowed("")).toBe(false);
  });

  it("korunanFetch kullanıcı bilgili düz-HTTP adrese istek GÖNDERMEZ", async () => {
    await expect(korunanFetch(`${ZEHIRLI}/api/auth/token`)).rejects.toBeInstanceOf(GuvensizBaglantiHatasi);
    expect(istekler).toEqual([]);
  });

  it("karşıt: yol / sorgu / parça içindeki `@` yetki kısmı DEĞİL; özel ağ http + https AYNEN izinli, genel http AYNEN reddedilir", () => {
    expect(isCleartextAllowed("http://192.168.1.5:8000")).toBe(true);
    expect(isCleartextAllowed("http://192.168.1.5:8000/api/kullanici@ornek")).toBe(true);
    expect(isCleartextAllowed("http://10.0.0.2/api?e=a@b")).toBe(true);
    expect(isCleartextAllowed("http://10.0.0.2#a@b")).toBe(false); // ESKİ davranış: `#` host'a dahil → IP değil → red (değişmedi)
    expect(isCleartextAllowed("https://abc.trycloudflare.com/x@y")).toBe(true);
    expect(isCleartextAllowed("http://evil.example:8000")).toBe(false);
    expect(isCleartextAllowed("ftp://192.168.1.5")).toBe(false);
    expect(soketAdresiGuvenliMi("ws://192.168.1.5:8000/ws?token=a@b")).toBe(true);
  });
});

describe("keşif: kayıtlı adres kullanıcı bilgisi taşıyorsa LAN SAYILMAZ (cihaz kimliği şartı atlanmaz)", () => {
  it("KIRMIZI (GB-A4): zehirli kayıtlı adres → kimlik denetimi uygulanır; yabancı deviceId yerel kimliği EZMEZ, jeton istenmez", async () => {
    await setStoredDeviceId("benim-cihaz");
    await AsyncStorage.setItem("@pemf_server_address", ZEHIRLI);
    tablo[`${ZEHIRLI}/api/health`] = [200, { service: "PEMF-Vet", deviceId: "yabanci" }];
    tablo[`${ZEHIRLI}/api/auth/token`] = [200, { token: "SALDIRGAN" }];
    await expect(discoverBackend("hafif")).resolves.toBeNull();
    expect(await getStoredDeviceId()).toBe("benim-cihaz");
    expect(istekler).not.toContain(`${ZEHIRLI}/api/auth/token`);
  });

  it("karşıt: kullanıcı bilgisiz özel ağ adresi AYNEN LAN (kimlik gevşek — bayat id gerçek cihazı reddetmez)", async () => {
    const LAN = "http://192.168.1.40:8000";
    await setStoredDeviceId("eski-id");
    await AsyncStorage.setItem("@pemf_server_address", LAN);
    tablo[`${LAN}/api/health`] = [200, { service: "PEMF-Vet", deviceId: "gercek-id" }];
    await expect(discoverBackend("hafif")).resolves.toEqual({ address: LAN, source: "saved" });
    expect(await getStoredDeviceId()).toBe("gercek-id");
    expect(istekler).toContain(`${LAN}/api/auth/token`);
  });

  it("karşıt: kullanıcı bilgisiz GENEL adres AYNEN kimlik şartlı (yabancı id → bağlanmaz)", async () => {
    const UZAK = "https://abc.trycloudflare.com";
    await setStoredDeviceId("benim-cihaz");
    await AsyncStorage.setItem("@pemf_server_address", UZAK);
    tablo[`${UZAK}/api/health`] = [200, { service: "PEMF-Vet", deviceId: "yabanci" }];
    await expect(discoverBackend("hafif")).resolves.toBeNull();
    expect(await getStoredDeviceId()).toBe("benim-cihaz");
  });
});
