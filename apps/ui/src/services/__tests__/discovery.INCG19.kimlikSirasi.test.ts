// Author: mertaygn, cglrgrkn
/**
 * INC-G1-9 (G1 erken incelemesi G1-GY-2 + G1-R4A4-1; R4-A.4 / KRD-1'in kalan kısmı) — keşifte KİMLİK yazım sırası.
 * =========================================================================================================
 * (1) `checkHealth(..., { anahtarSec: false })` (keşif merdiveni) anahtarı seçmiyordu ama kayıtlı cihaz KİMLİĞİNİ ve "otomatik
 *     eşleştirildi" bayrağını yine yazıyordu → yarışı kaybeden aday: adres A, anahtar A, kayıtlı kimlik B (sonraki alt ağ taraması /
 *     uzak yol B'ye gider). Artık kimlik yalnız UYGULANAN adresin cihazı için `apply`ta yazılır.
 * (2) mDNS adayı nesil (`gecersiz`) denetiminden ÖNCE sağlıktan geçiyordu → tarama sürerken başka kaynak bağlandıysa yan etkili yoklama.
 * (3) `apply` önce adresi atıyor, iki depolama beklemesinden SONRA anahtarı seçiyordu → aradaki istek yeni cihaza ESKİ cihazın anahtarıyla
 *     (401 → eşleştirme rehberi). Artık halka önce okunur, adres + anahtar AYNI eşzamanlı adımda atanır; okuma sürerken nesil eskidiyse
 *     aday uygulanmaz.
 * Sahte EN ALT: `fetch` (tablo), mDNS (gecikmeli) / NetInfo / bulut kaydı; halka + ayar GERÇEK (`config.ts`, SecureStore → bellek).
 */
const mockZc = { kip: "paketYok" as "paketYok" | "bul", adres: [] as string[], gecikmeMs: 0 };
jest.mock("react-native-zeroconf", () => {
  class Zeroconf {
    private h: Record<string, (s: unknown) => void> = {};
    on(e: string, f: (s: unknown) => void) {
      this.h[e] = f;
    }
    scan() {
      if (mockZc.kip === "bul") setTimeout(() => this.h.resolved?.({ addresses: mockZc.adres, port: 8000 }), mockZc.gecikmeMs);
    }
    stop() {}
    removeDeviceListeners() {}
  }
  return {
    __esModule: true,
    get default() {
      if (mockZc.kip === "paketYok") throw new Error("Cannot find module 'react-native-zeroconf'");
      return Zeroconf;
    },
  };
});
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { fetch: jest.fn(async () => ({ type: "wifi", details: { ipAddress: "10.0.5.23" } })) },
}));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { _kesifBellegiSifirla, discoverBackend } from "@/services/discovery";
import {
  anahtariCihazaBagla,
  cihazinAnahtariniSec,
  getStoredDeviceId,
  halkadakiAnahtar,
  serviceConfig,
  setStoredApiToken,
  setStoredDeviceId,
} from "@/services/config";
import { eslesmeTamam } from "@/services/eslesmeDurumu";

type Kayit = { url: string; init: { method?: string; headers?: Record<string, string>; signal?: AbortSignal } };
let istekler: Kayit[] = [];
let tablo: Record<string, unknown> = {};
const PEMF = (deviceId: string) => ({ service: "PEMF-Vet", deviceId });
const A = "http://192.168.1.10:8000";
const B = "http://192.168.1.20:8000";
const OS = Platform.OS;
const JUST_PAIRED = "@pemf_just_paired";
const saglikIstekleri = (taban: string) => istekler.filter((k) => k.url === `${taban}/api/health`);
const bekle = (ms: number) => new Promise<void>((c) => setTimeout(c, ms));
/** AsyncStorage sahtesinin yöntemleri zaten `jest.fn` — `spyOn(...).mockImplementation` asıl uygulamayı GERİ YÜKLEMEZ (restoreAllMocks yalnız
 *  spyOn'un kurduğu sarmalayıcıyı söker) → sarıcı sonraki testlerde kendini çağırır. Asıl uygulama saklanır, test sonunda geri konur. */
const geriYukle: (() => void)[] = [];
function sar(ad: "setItem" | "getItem", sarici: (asil: (...a: string[]) => Promise<unknown>) => (...a: string[]) => Promise<unknown>): void {
  const m = AsyncStorage[ad] as unknown as jest.Mock;
  const asil = m.getMockImplementation() as (...a: string[]) => Promise<unknown>;
  m.mockImplementation(sarici(asil));
  geriYukle.push(() => m.mockImplementation(asil));
}

/** Cihaz A'ya bağlı telefon: halkada A ve B'nin anahtarları, kayıtlı kimlik A, geçerli anahtar A. */
async function aBagliKur(): Promise<void> {
  await anahtariCihazaBagla("cihaz-B", "anahtar-B");
  await anahtariCihazaBagla("cihaz-A", "anahtar-A");
  await setStoredDeviceId("cihaz-A");
  await cihazinAnahtariniSec("cihaz-A");
  await AsyncStorage.removeItem(JUST_PAIRED);
  expect(serviceConfig.apiToken).toBe("anahtar-A");
}

beforeEach(async () => {
  istekler = [];
  tablo = {};
  mockZc.kip = "paketYok";
  mockZc.adres = [];
  mockZc.gecikmeMs = 0;
  await AsyncStorage.clear();
  await setStoredApiToken("");
  _kesifBellegiSifirla();
  eslesmeTamam();
  (Platform as { OS: string }).OS = "android";
  global.fetch = jest.fn(async (u: unknown, init: Kayit["init"] = {}) => {
    const k = { url: String(u), init };
    istekler.push(k);
    const y = tablo[k.url];
    if (typeof y === "function") return (y as (k: Kayit) => Promise<unknown>)(k);
    if (!y) throw new TypeError("Network request failed");
    return { ok: true, status: 200, json: async () => y, text: async () => JSON.stringify(y) };
  }) as unknown as typeof fetch;
});
afterEach(() => {
  while (geriYukle.length) geriYukle.pop()?.();
  (Platform as { OS: string }).OS = OS;
});

describe("INC-G1-9 (1) — kayıtlı kimlik yalnız UYGULANAN adresin cihazı", () => {
  it("KRİTİK yarış: tam tur B'yi (mDNS) doğrularken hafif yoklama A'ya bağlanır → kimlik A KALIR, 'otomatik eşleştirildi' YOK", async () => {
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", A);
    mockZc.kip = "bul";
    mockZc.adres = ["192.168.1.20"];
    let bBirak: () => void = () => {};
    const bBekle = new Promise<void>((c) => {
      bBirak = c;
    });
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed");
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A") };
    };
    tablo[`${B}/api/health`] = async () => {
      await bBekle;
      return { ok: true, status: 200, json: async () => PEMF("cihaz-B") };
    };
    const tam = discoverBackend("tam");
    await bekle(100); // tam tur: A düştü → mDNS B → B sağlığı uçuşta
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    bBirak();
    expect(await tam).toBeNull();
    expect(serviceConfig.apiBaseUrl).toBe(`${A}/api`);
    expect(serviceConfig.apiToken).toBe("anahtar-A");
    expect(await getStoredDeviceId()).toBe("cihaz-A"); // eskiden "cihaz-B" (adres A, anahtar A, kimlik B)
    expect(await AsyncStorage.getItem(JUST_PAIRED)).toBeNull(); // yarışı kaybeden aday "otomatik eşleştirildi" dedirtmez
  });

  it("KARŞIT: uygulanan adresin kimliği YAZILIR ve yeni cihazsa 'otomatik eşleştirildi' bayrağı kurulur (kendini onarma sürer)", async () => {
    await AsyncStorage.setItem("@pemf_server_address", B);
    tablo[`${B}/api/health`] = PEMF("cihaz-B");
    expect(await discoverBackend("tam")).toEqual({ address: B, source: "saved" });
    expect(await getStoredDeviceId()).toBe("cihaz-B");
    expect(await AsyncStorage.getItem(JUST_PAIRED)).toBe("cihaz-B");
  });

  it("KRİTİK INC-E-14 alt ağ yarışı: /24 parçası yanıt beklerken hafif yoklama A'ya bağlanır → kaybeden C ne KİMLİK ne ANAHTAR yazar", async () => {
    // INC-E-14 (E:G4b erken incelemesi E-G4b-2 · Y619 · R243 E:G4b2): eski test yalnız "uygulanırsa yazılır" yarısını ölçüyordu —
    // discoverSubnet'e `setStoredDeviceId(winner…)` geri eklense de yeşildi (mutant HAYATTA). Alt ağ yolu: kayıtlı A düşük, mDNS paketi yok,
    // uzak yok → /24 taraması (telefonun 10.0.5'i boş, sonra 192.168.1). C eski bir backend gibi LAN'da anahtar VERİR (`/api/auth/token` 200).
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", A);
    const C = "http://192.168.1.1:8000";
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed");
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A") };
    };
    let cBirak: () => void = () => {};
    const cBekle = new Promise<void>((c) => {
      cBirak = c;
    });
    let cYoklandi: () => void = () => {};
    const cYoklandiP = new Promise<void>((c) => {
      cYoklandi = c;
    });
    tablo[`${C}/api/health`] = async () => {
      cYoklandi();
      await cBekle;
      return { ok: true, status: 200, json: async () => PEMF("cihaz-C") };
    };
    tablo[`${C}/api/auth/token`] = { token: "anahtar-C" };
    const tam = discoverBackend("tam");
    await cYoklandiP; // tam tur alt ağ parçasında: C'nin sağlık yanıtı uçuşta
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    cBirak();
    expect(await tam).toBeNull();
    expect(serviceConfig.apiBaseUrl).toBe(`${A}/api`);
    expect(serviceConfig.apiToken).toBe("anahtar-A"); // eskiden "anahtar-C" (kaybeden adayın provisionToken'ı): adres A, anahtar C → 401
    expect(await getStoredDeviceId()).toBe("cihaz-A"); // mutant (kazananın kimliği taramada yazılır): "cihaz-C"
    expect(await AsyncStorage.getItem(JUST_PAIRED)).toBeNull();
    expect(istekler.filter((k) => k.url === `${C}/api/auth/token`)).toHaveLength(0);
  });

  it("KRİTİK INC-E-14 alt ağ yarışı (2): kazananın ANAHTAR isteği uçuştayken hafif yoklama A'ya bağlanır → gelen anahtar YAZILMAZ", async () => {
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", A);
    const C = "http://192.168.1.1:8000";
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed");
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A") };
    };
    tablo[`${C}/api/health`] = PEMF("cihaz-C");
    let tBirak: () => void = () => {};
    const tBekle = new Promise<void>((c) => {
      tBirak = c;
    });
    let tIstendi: () => void = () => {};
    const tIstendiP = new Promise<void>((c) => {
      tIstendi = c;
    });
    tablo[`${C}/api/auth/token`] = async () => {
      tIstendi();
      await tBekle;
      return { ok: true, status: 200, json: async () => ({ token: "anahtar-C" }) };
    };
    // Kimlik yazımları gözlenir: kaybeden adayın kimliği GEÇİCİ olarak bile yazılmaz (sonradan A'nınki üstüne yazsa da arada istekler
    // "kimlik C" ile gider, "otomatik eşleştirildi" bayrağı kurulur).
    const kimlikYazimi: string[] = [];
    sar("setItem", (asil) => async (k, v) => {
      if (k === "@pemf_device_id") kimlikYazimi.push(v);
      return asil(k, v);
    });
    const tam = discoverBackend("tam");
    await tIstendiP; // tam tur C'yi seçti, anahtar isteği uçuşta
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    tBirak();
    expect(await tam).toBeNull();
    expect(serviceConfig.apiBaseUrl).toBe(`${A}/api`);
    expect(serviceConfig.apiToken).toBe("anahtar-A"); // eskiden "anahtar-C"
    expect(await getStoredDeviceId()).toBe("cihaz-A");
    expect(kimlikYazimi).not.toContain("cihaz-C"); // mutant (taramada kazananın kimliği yazılır): C yazılır, sonra A üstüne
    expect(await AsyncStorage.getItem(JUST_PAIRED)).toBeNull();
  });

  it("KARŞIT alt ağ: kazanan UYGULANIRSA kimliği yazılır ve anahtarı çekilir (kendini onarma sürer)", async () => {
    // Alt ağ yolu: kayıtlı adres yok, mDNS paketi yok, uzak yok → /24 taraması .1'den başlar.
    const C = "http://192.168.1.1:8000";
    tablo[`${C}/api/health`] = PEMF("cihaz-C");
    tablo[`${C}/api/auth/token`] = { token: "anahtar-C" };
    expect(await discoverBackend("tam")).toEqual({ address: C, source: "subnet" });
    expect(await getStoredDeviceId()).toBe("cihaz-C");
    expect(serviceConfig.apiToken).toBe("anahtar-C");
  });
});

describe("INC-G1-9 (2) — mDNS adayı nesil denetiminden SONRA sağlıktan geçer", () => {
  it("mDNS taraması sürerken hafif yoklama bağladıysa tam tur adayı (B) HİÇ yoklanmaz", async () => {
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", A);
    mockZc.kip = "bul";
    mockZc.adres = ["192.168.1.20"];
    mockZc.gecikmeMs = 300; // tarama sonucu geç gelir
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed");
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A") };
    };
    tablo[`${B}/api/health`] = PEMF("cihaz-B");
    const tam = discoverBackend("tam");
    await bekle(50); // tam tur: A düştü → mDNS taraması sürüyor
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    expect(await tam).toBeNull();
    expect(saglikIstekleri(B)).toHaveLength(0); // eskiden B sağlıktan geçiyordu (nesil eskidikten sonra)
    expect(await getStoredDeviceId()).toBe("cihaz-A");
  });
});

describe("INC-G1-9 (3) — adres ve anahtar AYNI eşzamanlı adımda", () => {
  it("KRİTİK: A'dan B'ye geçişte adres kalıcılaşırken bellekteki adres B ise anahtar da B'nin (arada A'nın anahtarı B'ye gitmez)", async () => {
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", B);
    tablo[`${B}/api/health`] = PEMF("cihaz-B");
    const goruntu: { taban: string; anahtar: string }[] = [];
    sar("setItem", (asil) => async (k, v) => {
      if (k === "@pemf_server_address") goruntu.push({ taban: serviceConfig.apiBaseUrl, anahtar: serviceConfig.apiToken });
      return asil(k, v);
    });
    expect(await discoverBackend("tam")).toEqual({ address: B, source: "saved" });
    expect(goruntu).toEqual([{ taban: `${B}/api`, anahtar: "anahtar-B" }]); // eskiden { B, "anahtar-A" }
    expect(serviceConfig.apiToken).toBe("anahtar-B");
    expect(await getStoredDeviceId()).toBe("cihaz-B");
  });

  it("halka okunurken hafif yoklama A'ya bağlarsa tam turun adayı (B) UYGULANMAZ — adres, anahtar, kimlik A'da kalır", async () => {
    await aBagliKur();
    await AsyncStorage.setItem("@pemf_server_address", A);
    mockZc.kip = "bul";
    mockZc.adres = ["192.168.1.20"];
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed");
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A") };
    };
    tablo[`${B}/api/health`] = PEMF("cihaz-B");
    // Tam turun B için halka okumasını tut: o sırada hafif yoklama A'ya bağlansın.
    let okumaBirak: () => void = () => {};
    const okumaBekle = new Promise<void>((c) => {
      okumaBirak = c;
    });
    let okumaBasladi: () => void = () => {};
    const okumaBasladiP = new Promise<void>((c) => {
      okumaBasladi = c;
    });
    let tutuldu = false;
    sar("getItem", (asil) => async (k) => {
      if (k === "secure:pemf_anahtar_halkasi" && !tutuldu && !aAcik) {
        tutuldu = true;
        okumaBasladi();
        await okumaBekle;
      }
      return asil(k);
    });
    const tam = discoverBackend("tam");
    await okumaBasladiP; // tam tur B'yi doğruladı, `apply(B)` halkayı okuyor
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    okumaBirak();
    expect(await tam).toBeNull();
    expect(serviceConfig.apiBaseUrl).toBe(`${A}/api`);
    expect(serviceConfig.apiToken).toBe("anahtar-A");
    expect(await getStoredDeviceId()).toBe("cihaz-A");
  });

  it("KARŞIT: halkada yoksa anahtar DEĞİŞMEZ (eski tek yuva); aynı anahtar yeniden yazılmaz", async () => {
    await setStoredApiToken("tek-yuva");
    await AsyncStorage.setItem("@pemf_server_address", B);
    tablo[`${B}/api/health`] = PEMF("cihaz-B");
    tablo[`${B}/api/system/info`] = { ok: 1 };
    expect(await discoverBackend("tam")).toEqual({ address: B, source: "saved" });
    expect(serviceConfig.apiToken).toBe("tek-yuva");
    // Aynı cihazda ikinci tur: halkada artık B'nin anahtarı = geçerli anahtar → yeniden kalıcı yazım YOK.
    expect(await halkadakiAnahtar("cihaz-B")).toBe("tek-yuva"); // KRD-1 göçü (2xx) halkaya yazdı
    const anahtarYazimi: string[] = [];
    sar("setItem", (asil) => async (k, v) => {
      if (k === "secure:pemf_api_token") anahtarYazimi.push(v);
      return asil(k, v);
    });
    _kesifBellegiSifirla();
    expect(await discoverBackend("tam")).toEqual({ address: B, source: "saved" });
    expect(anahtarYazimi).toEqual([]);
  });

  it("halkadakiAnahtar: boş kimlik / bozuk değer → null", async () => {
    expect(await halkadakiAnahtar("")).toBeNull();
    await AsyncStorage.setItem("secure:pemf_anahtar_halkasi", JSON.stringify({ "cihaz-X": 5 }));
    expect(await halkadakiAnahtar("cihaz-X")).toBeNull();
  });
});
