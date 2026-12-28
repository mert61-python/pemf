// Author: mertaygn, cglrgrkn
/**
 * R4-A.4 + KRD-1 (istem 136 G1) — telefonun ANAHTAR HALKASI keşifle birlikte.
 * =========================================================================
 * R4-A.4 (2.4.2 bağımsız incelemesi, sonda `ZINCIR\R242\r4\bulgular\A_sonda\eslesme.test.ts` 1. test KIRMIZI): iki cihazlı ağda tam tur
 * mDNS'te B'yi doğrularken hafif yoklama A'ya bağlanıyordu → sağlık denetimi B'nin kimliğiyle halkadan B'nin ANAHTARINI seçiyordu
 * (`checkHealth` → `setStoredDeviceId` → `cihazinAnahtariniSec`), adres ise A kalıyordu → A 401, eşleştirme rehberi. DÜZELTME: anahtar
 * yalnız adres UYGULANDIKTAN sonra, uygulanan adresin cihazı için seçilir (`discovery.apply`).
 * KRD-1 (sahip 21-12: "her güncellemede böyle mi olacak"): 2.4.2'ye geçişte eski TEK yuvadaki anahtar halkaya taşınmıyordu → iki cihazlı
 * kullanıcı ikinciyle eşleşince ilkini kaybediyor, her cihazla bir kez kod giriyordu. DÜZELTME: adres uygulanınca halka bu cihazı da bu
 * anahtarı da bilmiyorsa anahtar cihaza karşı kimlik isteyen uçta sınanır; YALNIZ 2xx ise halkaya yazılır (kod istemeden göç).
 * Sahte EN ALT: `fetch` (tablo), mDNS / NetInfo / bulut kaydı; halka + ayar GERÇEK (`config.ts`, SecureStore → bellek).
 */
const mockZc = { kip: "paketYok" as "paketYok" | "bul", adres: [] as string[] };
jest.mock("react-native-zeroconf", () => {
  class Zeroconf {
    private h: Record<string, (s: unknown) => void> = {};
    on(e: string, f: (s: unknown) => void) {
      this.h[e] = f;
    }
    scan() {
      if (mockZc.kip === "bul") setTimeout(() => this.h.resolved?.({ addresses: mockZc.adres, port: 8000 }), 0);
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
import { _kesifBellegiSifirla, discoverBackend, exchangeCodeForToken } from "@/services/discovery";
import {
  anahtariCihazaBagla,
  cihazinAnahtariniSec,
  serviceConfig,
  getStoredDeviceId,
  loadStoredApiToken,
  setStoredApiToken,
  setStoredDeviceId,
} from "@/services/config";
import { eslesmeGerekliMi, eslesmeTamam } from "@/services/eslesmeDurumu";

type Kayit = { url: string; init: { method?: string; headers?: Record<string, string>; signal?: AbortSignal } };
let istekler: Kayit[] = [];
let tablo: Record<string, unknown> = {};
const PEMF = (deviceId: string) => [200, { service: "PEMF-Vet", deviceId }];
const A = "http://192.168.1.10:8000";
const B = "http://192.168.1.20:8000";
const OS = Platform.OS;

/** `/api/system/info`: yalnız beklenen anahtarla 200, değilse 401 "eşleştirilmemiş". */
const bilgiUcu = (gecerliAnahtar: string) => async (k: Kayit) =>
  k.init.headers?.["X-API-Key"] === gecerliAnahtar
    ? { ok: true, status: 200, json: async () => ({}) }
    : { ok: false, status: 401, json: async () => ({ kod: "eslestirilmemis", detail: "x" }) };
/** Halkanın ham kaydı (SecureStore → jest'te "secure:" önekli bellek) — göçün GERÇEKTEN o cihaza yazıldığını okur. */
const halka = async (): Promise<Record<string, string>> =>
  JSON.parse((await AsyncStorage.getItem("secure:pemf_anahtar_halkasi")) || "{}");
const bilgiIstekleri = (taban: string) => istekler.filter((k) => k.url === `${taban}/api/system/info`);

beforeEach(async () => {
  istekler = [];
  tablo = {};
  mockZc.kip = "paketYok";
  mockZc.adres = [];
  await AsyncStorage.clear(); // halka da (SecureStore → AsyncStorage belleği)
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
    const [durum, govde] = y as [number, unknown];
    return { ok: durum >= 200 && durum < 300, status: durum, json: async () => govde, text: async () => JSON.stringify(govde) };
  }) as unknown as typeof fetch;
});
afterEach(() => {
  (Platform as { OS: string }).OS = OS;
});

describe("R4-A.4 — anahtar yalnız UYGULANAN adresin cihazı için seçilir", () => {
  it("KRİTİK yarış: tam tur B'yi (mDNS) doğrularken hafif yoklama A'ya bağlanır → adres A, anahtar A'nınki", async () => {
    await anahtariCihazaBagla("cihaz-B", "anahtar-B");
    await anahtariCihazaBagla("cihaz-A", "anahtar-A");
    await setStoredDeviceId("cihaz-A");
    await cihazinAnahtariniSec("cihaz-A");
    expect(serviceConfig.apiToken).toBe("anahtar-A");
    await AsyncStorage.setItem("@pemf_server_address", A);
    mockZc.kip = "bul";
    mockZc.adres = ["192.168.1.20"];
    let bBirak: () => void = () => {};
    const bBekle = new Promise<void>((c) => {
      bBirak = c;
    });
    let aAcik = false;
    tablo[`${A}/api/health`] = async () => {
      if (!aAcik) throw new TypeError("Network request failed"); // A henüz açılıyor
      return { ok: true, status: 200, json: async () => PEMF("cihaz-A")[1] };
    };
    tablo[`${B}/api/health`] = async () => {
      await bBekle;
      return { ok: true, status: 200, json: async () => PEMF("cihaz-B")[1] };
    };
    const tam = discoverBackend("tam");
    await new Promise((c) => setTimeout(c, 100)); // tam tur: A düştü → mDNS B → B sağlığı uçuşta
    aAcik = true;
    expect(await discoverBackend("hafif")).toEqual({ address: A, source: "saved" });
    bBirak();
    expect(await tam).toBeNull(); // nesil koruması: B uygulanmaz
    expect(serviceConfig.apiBaseUrl).toBe(`${A}/api`);
    expect(serviceConfig.apiToken).toBe("anahtar-A");
  });

  it("KARŞIT: tek adayda adres uygulanınca o cihazın halkadaki anahtarı SEÇİLİR (TE-2 davranışı sürer)", async () => {
    await anahtariCihazaBagla("cihaz-A", "anahtar-A");
    await anahtariCihazaBagla("cihaz-B", "anahtar-B");
    await setStoredApiToken("anahtar-B");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A");
    expect(await discoverBackend("tam")).toEqual({ address: A, source: "saved" });
    expect(serviceConfig.apiToken).toBe("anahtar-A");
    expect(bilgiIstekleri(A)).toHaveLength(0); // halka biliyor → göç sınaması YOK
  });
});

describe("R4-A.4 — kenar kolları", () => {
  it("eski backend (sağlıkta deviceId YOK) → adres uygulanır, anahtar seçimi / göç sınaması YAPILMAZ", async () => {
    await anahtariCihazaBagla("cihaz-A", "anahtar-A");
    await setStoredApiToken("eski");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = [200, { service: "PEMF-Vet" }];
    expect(await discoverBackend("tam")).toEqual({ address: A, source: "saved" });
    expect(serviceConfig.apiToken).toBe("eski");
    expect(bilgiIstekleri(A)).toHaveLength(0);
  });

  it("alt ağ taramasının kazananı: kimliği kaydedilir, anahtarı adres UYGULANINCA seçilir", async () => {
    await anahtariCihazaBagla("cihaz-A", "anahtar-A");
    await setStoredApiToken("baska");
    const S = "http://10.0.5.1:8000"; // NetInfo 10.0.5.23 → /24 taramasının ilk önceliği
    tablo[`${S}/api/health`] = PEMF("cihaz-A");
    expect(await discoverBackend("tam")).toEqual({ address: S, source: "subnet" });
    expect(serviceConfig.apiToken).toBe("anahtar-A");
    expect(await getStoredDeviceId()).toBe("cihaz-A");
  }, 30000);

  it("alt ağ kazananı ESKİ backend (deviceId yok) → bağlanır, kimlik / anahtar değişmez", async () => {
    await anahtariCihazaBagla("cihaz-A", "anahtar-A");
    await setStoredApiToken("baska");
    const S = "http://10.0.5.1:8000";
    tablo[`${S}/api/health`] = [200, { service: "PEMF-Vet" }];
    expect(await discoverBackend("tam")).toEqual({ address: S, source: "subnet" });
    expect(serviceConfig.apiToken).toBe("baska");
    expect(await getStoredDeviceId()).toBeNull();
  }, 30000);
});

describe("KRD-1 — eski tek yuvadaki anahtar ilk doğrulanmış bağlantıda halkaya taşınır (kod istemeden)", () => {
  it("KRİTİK: 2.4.1'den kalan anahtar A'da geçerli → halkaya A'nın anahtarı olarak yazılır; B ile eşleşince A KAYBOLMAZ", async () => {
    await setStoredApiToken("eski-A"); // halka BOŞ (2.4.1 tek yuva)
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A");
    tablo[`${A}/api/system/info`] = bilgiUcu("eski-A");
    expect(await discoverBackend("tam")).toEqual({ address: A, source: "saved" });
    expect(await halka()).toEqual({ "cihaz-A": "eski-A" });
    // İkinci cihazla kodla eşleş (takas yanıtı deviceId taşır).
    tablo[`${B}/api/auth/exchange`] = [200, { token: "anahtar-B", deviceId: "cihaz-B" }];
    expect(await exchangeCodeForToken(B, "K7M2Q9XA")).toBe(true);
    expect(serviceConfig.apiToken).toBe("anahtar-B");
    // A'ya dönüş: A'nın eski anahtarı seçilir (eskiden B'ninki kalıyordu → 401, yeniden kod).
    expect(await discoverBackend("tam")).toEqual({ address: A, source: "saved" });
    expect(serviceConfig.apiToken).toBe("eski-A");
    expect(eslesmeGerekliMi()).toBe(false);
  });

  it("KARŞIT: anahtar bu cihazda GEÇERSİZ (401) → halkaya yazılmaz, eşleştirme sinyali VERİLMEZ, sonraki yoklama yeniden SINAMAZ", async () => {
    await setStoredApiToken("baskasinin");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A");
    tablo[`${A}/api/system/info`] = bilgiUcu("eski-A");
    await discoverBackend("tam");
    expect(await halka()).toEqual({});
    expect(eslesmeGerekliMi()).toBe(false);
    await discoverBackend("tam");
    expect(bilgiIstekleri(A)).toHaveLength(1); // aynı (cihaz, anahtar) için tek sınama
  });

  it("KARŞIT: anahtar halkada BAŞKA cihaza bağlı → bu cihaza taşınmaz, sınama isteği bile GİTMEZ", async () => {
    await anahtariCihazaBagla("cihaz-B", "anahtar-B");
    await setStoredApiToken("anahtar-B");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A");
    tablo[`${A}/api/system/info`] = bilgiUcu("anahtar-B");
    await discoverBackend("tam");
    expect(bilgiIstekleri(A)).toHaveLength(0);
    expect(await halka()).toEqual({ "cihaz-B": "anahtar-B" });
  });

  it("KARŞIT: sınama ASILI kalırsa sağlık süresinde (2,5 sn) iptal edilir → yazılmaz, keşif bağlı kalır", async () => {
    jest.useFakeTimers();
    try {
      await setStoredApiToken("eski-A");
      await AsyncStorage.setItem("@pemf_server_address", A);
      tablo[`${A}/api/health`] = PEMF("cihaz-A");
      let iptal = false;
      tablo[`${A}/api/system/info`] = (k: Kayit) =>
        new Promise((_coz, red) =>
          k.init.signal?.addEventListener("abort", () => {
            iptal = true;
            red(new Error("AbortError"));
          }),
        );
      const tur = discoverBackend("tam");
      for (let i = 0; i < 4 && !iptal; i++) await jest.advanceTimersByTimeAsync(2600);
      expect(await tur).toEqual({ address: A, source: "saved" });
      expect(iptal).toBe(true); // aparat: zaman aşımı GERÇEKTEN iptal etti
      expect(await halka()).toEqual({});
    } finally {
      jest.useRealTimers();
    }
  });

  it("KARŞIT: sınama ağ hatası → yazılmaz, keşif yine bağlanır; anahtar yoksa hiç sınanmaz", async () => {
    await setStoredApiToken("eski-A");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A"); // system/info tabloda yok → ağ hatası
    expect(await discoverBackend("tam")).toEqual({ address: A, source: "saved" });
    expect(await halka()).toEqual({});
    _kesifBellegiSifirla();
    await setStoredApiToken("");
    istekler = [];
    await discoverBackend("tam");
    expect(bilgiIstekleri(A)).toHaveLength(0);
  });
});

describe("KRD-1 KALICI KAPI — uygulama / paket güncellemesinden sonra eşleşme SÜRER (telefon yarısı; backend: backend/server/tests/test_KRD1_…)", () => {
  it("2.4.2 APK'nın yazdığı halka + anahtar + cihaz kimliği AYNI depolama adlarından okunur (ad değişirse güncellemede eşleşme kaybolur)", async () => {
    // Önceki sürümün yazdığı ham kayıtlar (SecureStore → jest'te "secure:" önekli bellek; kimlik AsyncStorage).
    await AsyncStorage.setItem("secure:pemf_anahtar_halkasi", JSON.stringify({ "cihaz-A": "anahtar-A", "cihaz-B": "anahtar-B" }));
    await AsyncStorage.setItem("secure:pemf_api_token", "anahtar-B");
    await AsyncStorage.setItem("@pemf_device_id", "cihaz-B");
    serviceConfig.apiToken = "";
    await loadStoredApiToken(); // yeni sürüm açıldı
    expect(serviceConfig.apiToken).toBe("anahtar-B");
    expect(await getStoredDeviceId()).toBe("cihaz-B");
    await AsyncStorage.setItem("@pemf_server_address", A);
    tablo[`${A}/api/health`] = PEMF("cihaz-A");
    await discoverBackend("tam");
    expect(serviceConfig.apiToken).toBe("anahtar-A"); // A'ya kod istemeden bağlanır
    expect(bilgiIstekleri(A)).toHaveLength(0);
  });
});
