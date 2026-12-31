// Author: mertaygn, cglrgrkn
/**
 * TE-14 (i) (istem 120 R1c · tezgâh 15-12 20:16, telefon günlüğü): eşleşmesiz telefon LattePanda'yı BULDU ama her istek 401 aldı; 401'ler
 * durmadan yineleniyor, keşif ~5 sn'de bir yeniden başlıyordu (pil / ağ). SÖZLEŞME: "eşleştirilmemiş" reddinden sonra korumalı GET'ler,
 * keşif ve soket ≤ 30 sn'de bir dener; eşleşince (yeni anahtar) BEKLEMEDEN bağlanır; korumalı uç yanıt verince "eşleştirilmemiş"
 * sinyali kalkar; POST (ACİL DURDUR / STOP) hiç seyrekleşmez. GEÇ GELEN VERİ: ret açılıştan SONRA gelir → yoklama aralığı o an yeniden kurulur.
 * GERÇEK: LiveDataContext · apiClient · discovery · wsClient · config · eslesmeDurumu. SAHTE: fetch / WebSocket / mDNS / NetInfo (en alt kat).
 */
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("react-native-zeroconf", () => ({
  __esModule: true,
  default: class {
    on() {}
    scan() {}
    stop() {}
    removeDeviceListeners() {}
  },
}));
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { fetch: async () => ({ type: "wifi", isConnected: true, details: {} }), addEventListener: () => () => {} },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { apiGet, apiPost } from "@/services/apiClient";
import { serviceConfig } from "@/services/config";
import { ESLESMEMIS_KODU, ESLESMEMIS_TEKRAR_MS, eslesmeGerekliMi, eslesmeTamam } from "@/services/pairingState";
import { baslatmaIzle } from "@/services/tourGateway";
import { tanitimDeposu } from "@/tutorial/tourCard";
import { PC, Probe, ilerle, iz, iziSifirla } from "./connectionRig";

const ESKI = "baska-cihazin-anahtari";
const DOGRU = "bu-cihazin-anahtari";
/** İkinci cihaz (başka adres, başka kimlik); `ESKI` anahtarı o da tanımaz. */
const PC2 = "10.235.247.60";
/** Cihaz: `ESKI` anahtarı eşleşmemiş sayar; `DOGRU` kabul. */
const istekler: { t: number; yol: string; yontem: string }[] = [];
const soketler: { t: number; jeton: string }[] = [];
let origWS: unknown;
let origFetch: unknown;
let u: ReturnType<typeof render> | null = null;

const yanit = (status: number, govde: unknown) => ({
  ok: status < 400, status, headers: { get: () => null }, json: async () => govde, text: async () => JSON.stringify(govde),
});
function cihaz(url: string, init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }): Promise<unknown> {
  const m = /^http:\/\/([^/:]+)(?::\d+)?(\/[^?]*)/.exec(String(url));
  if (m?.[1] !== PC && m?.[1] !== PC2) {
    return new Promise((_r, rej) => {
      init?.signal?.addEventListener?.("abort", () => rej(new Error("Aborted")));
    });
  }
  const yol = m[2];
  istekler.push({ t: Date.now(), yol, yontem: init?.method ?? "GET" });
  const govde = (): unknown => {
    if (yol === "/api/health") return yanit(200, { service: "PEMF-Vet", status: "online", deviceId: m[1] === PC ? "cihaz-1" : "cihaz-2" });
    if (yol === "/api/auth/token") return yanit(403, { detail: "Bu cihaz eşleştirilmemiş", kod: ESLESMEMIS_KODU });
    if (init?.headers?.["X-API-Key"] === DOGRU) return yanit(200, yol === "/api/dashboard-snapshot" ? { coils: [], notifications: [] } : { ok: 1 });
    return yanit(401, { detail: "Bu cihaz eşleştirilmemiş", kod: ESLESMEMIS_KODU });
  };
  return new Promise((res) => setTimeout(() => res(govde()), yol === "/api/dashboard-snapshot" ? goruntuGecikmesi : 20));
}
/** Korumalı canlı veri yanıtının gecikmesi (geç gelen yanıt sıraları için). */
let goruntuGecikmesi = 20;
/** Backend: `accept()` ÖNCE, `close(1008)` SONRA (auth reddi) — açılış bağlantı kanıtı DEĞİL. */
class CihazWS {
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    if (!url.includes(PC)) return;
    const jeton = /token=([^&]*)/.exec(url)?.[1] ?? "";
    soketler.push({ t: Date.now(), jeton });
    setTimeout(() => {
      if (this.readyState === 3) return;
      this.readyState = 1;
      this.onopen?.();
      if (jeton !== DOGRU) {
        setTimeout(() => {
          if (this.readyState === 3) return;
          this.readyState = 3;
          this.onclose?.({ code: 1008 });
        }, 5);
      }
    }, 20);
  }
  send(d: string) {
    if (JSON.parse(d).type === "ping") setTimeout(() => this.onmessage?.({ data: '{"type":"pong"}' }), 5);
  }
  close() {
    this.readyState = 3;
  }
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => {});
  iziSifirla();
  istekler.length = 0;
  soketler.length = 0;
  eslesmeTamam();
  goruntuGecikmesi = 20;
  await AsyncStorage.clear();
  await AsyncStorage.setItem("@pemf_server_address", PC);
  await AsyncStorage.setItem("@pemf_device_id", "cihaz-1");
  serviceConfig.apiBaseUrl = `http://${PC}:8000/api`;
  serviceConfig.bridgeBaseUrl = `http://${PC}:8000/api`;
  serviceConfig.websocketUrl = `ws://${PC}:8000/ws`;
  serviceConfig.apiToken = ESKI;
  origWS = (global as unknown as { WebSocket: unknown }).WebSocket;
  (global as unknown as { WebSocket: unknown }).WebSocket = CihazWS;
  origFetch = global.fetch;
  global.fetch = jest.fn(cihaz) as unknown as typeof fetch;
});
afterEach(async () => {
  u?.unmount();
  u = null;
  await ilerle(60000, 1000);
  eslesmeTamam();
  jest.restoreAllMocks();
  (global as unknown as { WebSocket: unknown }).WebSocket = origWS;
  global.fetch = origFetch as typeof fetch;
  jest.clearAllTimers();
  jest.useRealTimers();
});

/** Ekrana en az bir gerçek canlı görüntü yazıldı mı. */
let goruntuYazildi = false;
const Gorulen = () => {
  goruntuYazildi = useLiveData().haveRealData;
  return null;
};
function ac() {
  u = render(
    <LiveDataProvider>
      <Probe />
      <Gorulen />
    </LiveDataProvider>,
  );
}
const say = (yol: string, t0: number) => istekler.filter((i) => i.yol === yol && i.t >= t0).length;

it("KRİTİK TE-14 (i): eşleşmemiş cihazda 2 dk → aynı uca 401 en çok 30 sn'de bir; keşif (sağlık) ve soket seyrek", async () => {
  ac();
  await ilerle(10000);
  expect(eslesmeGerekliMi()).toBe(true); // ön-doğrulama: ret görüldü → rehber sinyali (AppShell rehberi açar)
  const t0 = Date.now();
  await ilerle(120000, 100);
  expect(say("/api/dashboard-snapshot", t0)).toBeGreaterThanOrEqual(3); // tümden durmaz: cihazda durum değişirse görülür
  expect(say("/api/dashboard-snapshot", t0)).toBeLessThanOrEqual(5); // eskiden 5 sn'de bir → 24
  expect(say("/api/health", t0)).toBeLessThanOrEqual(10); // eskiden hafif yoklama 5 sn'de bir → 24+
  expect(soketler.filter((s) => s.t >= t0).length).toBeLessThanOrEqual(5); // 1008 sonrası 30 sn'de bir
});

it("KRİTİK TE-14 (i): eşleşince (yeni anahtar) BEKLEMEDEN bağlanır; sinyal kalkar", async () => {
  ac();
  await ilerle(20000);
  expect(iz.durum).toBe("offline");
  serviceConfig.apiToken = DOGRU; // kodla eşleşme (services/pairing.cihazaBaglan) anahtarı yazar, sonra rehber reconnect() çağırır
  const t0 = Date.now();
  await act(async () => { iz.reconnect(); });
  await ilerle(1000);
  expect(iz.durum).toBe("live");
  expect(say("/api/dashboard-snapshot", t0)).toBeGreaterThanOrEqual(1); // eski ret yeni anahtarı BEKLETMEZ
  expect(eslesmeGerekliMi()).toBe(false); // korumalı uç yanıt verdi → şerit kalkar
});

it("TE-14 (i): eşleşme tamamlanınca (eslesmeTamam) kimse yeniden bağlan demese de hafif yoklama 5 sn'ye döner ve bağlanır", async () => {
  ac();
  await ilerle(20000);
  serviceConfig.apiToken = DOGRU;
  await act(async () => { eslesmeTamam(); });
  await ilerle(6000);
  expect(iz.durum).toBe("live");
});

it("TE-14 (i): eslesmeTamam ret belleğini siler — AYNI anahtarla da istek hemen gider (cihaz tarafında eşleşme geri geldiyse)", async () => {
  const getir = async () => {
    const p = apiGet("/operators", null, { silent: true });
    await act(async () => { jest.advanceTimersByTime(30); });
    await p;
  };
  await getir();
  eslesmeTamam();
  await getir();
  expect(say("/api/operators", 0)).toBe(2);
});

it("TE-14 (i): apiGet — son ret ağa çıkmadan YİNELENİR (durum + gerekçe çağırana aynen); süre dolunca yeniden sorar; başka uç / anahtar etkilenmez", async () => {
  const getir = async (yol: string, hata?: jest.Mock) => {
    const p = apiGet(yol, "YEDEK", { silent: true, onHttpError: hata });
    await act(async () => { jest.advanceTimersByTime(30); });
    return p;
  };
  const h1 = jest.fn();
  const h2 = jest.fn();
  expect(await getir("/operators", h1)).toBe("YEDEK");
  expect(await getir("/operators", h2)).toBe("YEDEK");
  expect(await getir("/operators")).toBe("YEDEK");
  expect(say("/api/operators", 0)).toBe(1);
  expect(h2.mock.calls).toEqual(h1.mock.calls);
  expect(h2).toHaveBeenCalledWith(401, "Bu cihaz eşleştirilmemiş", expect.objectContaining({ kod: ESLESMEMIS_KODU }), expect.objectContaining({ kind: "unpaired" }));
  await getir("/patients");
  expect(say("/api/patients", 0)).toBe(1);
  await act(async () => { jest.advanceTimersByTime(ESLESMEMIS_TEKRAR_MS); });
  await getir("/operators");
  expect(say("/api/operators", 0)).toBe(2);
  serviceConfig.apiToken = DOGRU;
  expect(await getir("/operators")).toEqual({ ok: 1 });
});

it("KRİTİK güvenlik TE-14 (i): POST (STOP / ACİL DURDUR) ret belleğine BAKMAZ — her basışta gider", async () => {
  for (let i = 0; i < 3; i += 1) {
    const p = apiPost("/coil/batch", { start: false }, null, { durdurma: true, silent: true });
    await act(async () => { jest.advanceTimersByTime(30); });
    await p;
  }
  expect(istekler.filter((i) => i.yol === "/api/coil/batch" && i.yontem === "POST").length).toBe(3);
});

it.each([
  ["anahtar değişti", async () => { serviceConfig.apiToken = ESKI; }, true],
  ["başka cihaza geçildi", async () => {
    await AsyncStorage.multiSet([["@pemf_server_address", PC2], ["@pemf_device_id", "cihaz-2"]]);
    serviceConfig.apiToken = ESKI;
    serviceConfig.apiBaseUrl = `http://${PC2}:8000/api`;
  }, false],
])("KRİTİK SIRA (DA-45 · TD-G86-2): %s; önceki isteğin GEÇ gelen kabulü yeni reddi SİLMEZ, önceki cihazın görüntüsü ekrana YAZILMAZ", async (_ad, degis, ayniCihaz) => {
  serviceConfig.apiToken = DOGRU;
  goruntuGecikmesi = 3000;
  ac();
  for (let i = 0; i < 100 && !say("/api/dashboard-snapshot", 0); i += 1) await ilerle(10, 10);
  expect(say("/api/dashboard-snapshot", 0)).toBeGreaterThan(0); // eski anahtarla gitti, yanıtı yolda
  await ilerle(500, 50); // açılış keşfi biter (yoksa kayıtlı eski adrese kendisi döner)
  await degis();
  const p = apiGet("/operators", null, { silent: true });
  await ilerle(100, 10);
  await p;
  expect(eslesmeGerekliMi()).toBe(true);
  expect(goruntuYazildi).toBe(false);
  await ilerle(3200, 100); // eski kabul şimdi geldi
  expect(eslesmeGerekliMi()).toBe(true);
  expect(goruntuYazildi).toBe(ayniCihaz);
  expect(serviceConfig.apiBaseUrl).toBe(`http://${ayniCihaz ? PC : PC2}:8000/api`);
});

it("KRİTİK (INC-A-73): canlı veri okumasının reddi tanıtımdaki örnek Durdur'u cihazdan uzak tutar; kod girilip canlı veri okununca yeniden gider", async () => {
  const birak = tanitimDeposu.seridiBagla();
  const bitti = baslatmaIzle("/session/start"); // DA-40: Durdur yalnız gerçek bir başlatma uçuştayken cihaza da gider
  const ornekDurdur = async () => {
    await apiPost("/session/start", { duration_minutes: 5 }, null);
    expect(await apiPost("/session/stop", {}, null, { durdurma: true })).toMatchObject({ tanitim: true });
    return say("/api/session/stop", 0);
  };
  ac();
  await act(async () => void tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "", ornekIrk: "", ornekSahip: "" })); // ret SONRA gelir
  await ilerle(10000);
  expect(await ornekDurdur()).toBe(0);
  serviceConfig.apiToken = DOGRU;
  await act(async () => { iz.reconnect(); });
  await ilerle(1000);
  expect(await ornekDurdur()).toBe(1);
  await act(async () => {
    bitti(401);
    tanitimDeposu.kapat("kullanici");
    birak();
  });
});
