// Author: mertaygn, cglrgrkn
/**
 * BG91 · Y777 (3) — çıkışta olağan durdurma: iki teyit (sunucu + taze durum) birden yoksa ACİL DURDUR'a bırakılır.
 * GERÇEK: exitStop, apiClient, tanıtım geçidi, durdurma teyidi, emergencyStop. SAHTE: yalnız ağ.
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" } }));

import { apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { EXIT_CHECK_TRIES, stopForExit } from "@/services/exitStop";
import { modulApi } from "@/services/moduller";
import { tanitimGecidiKur } from "@/services/tanitimGecidi";

type Yanit = { ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> };
const yanit = (govde: unknown, status = 200): Yanit => ({ ok: status < 300, status, json: async () => govde, text: async () => JSON.stringify(govde) });
const BOS = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const SUREN = { ...BOS, coils: [{ id: 1, running: true }] };

let istekler: string[] = [];
let durdurmaYaniti: () => Yanit | Promise<Yanit>;
let durumlar: unknown[] = [];
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  istekler = [];
  durdurmaYaniti = () => yanit({ status: "success" });
  durumlar = [BOS];
  globalThis.fetch = jest.fn(async (url: string, init?: { method?: string }) => {
    const yol = url.replace("http://127.0.0.1:8000/api", "");
    istekler.push(`${init?.method ?? "GET"} ${yol}`);
    if (yol === "/session/stop") return durdurmaYaniti();
    if (yol === "/dashboard-snapshot") return yanit(durumlar.length > 1 ? durumlar.shift() : durumlar[0]);
    return yanit({ status: "success", confirmed: true });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  tanitimGecidiKur(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const dene = async () => {
  const s = stopForExit();
  await jest.advanceTimersByTimeAsync(20_000);
  return s;
};
const durumOkuma = () => istekler.filter((i) => i === "GET /dashboard-snapshot").length;

it("KRİTİK: sunucu onayladı + taze durum boşta → durdu sayılır; ACİL DURDUR ucu ÇAĞRILMAZ (cihaz kilitlenmez)", async () => {
  await expect(dene()).resolves.toBe(true);
  expect(istekler).toEqual(["POST /session/stop", "GET /dashboard-snapshot"]);
});

it("açık seans yokken sunucu 'ok' der (bobinlere durdurma yine gider) → teyittir", async () => {
  durdurmaYaniti = () => yanit({ status: "ok" });
  await expect(dene()).resolves.toBe(true);
});

it("durum paketi bir an geç tazelenirse yeniden okunur", async () => {
  durumlar = [SUREN, SUREN, BOS];
  await expect(dene()).resolves.toBe(true);
  expect(durumOkuma()).toBe(3);
});

it.each([
  ["409: bobinin durduğu doğrulanamadı", () => yanit({ detail: "x", hardware_stop_unconfirmed: [2] }, 409)],
  ["200 ama teyitsiz bobin listesi", () => yanit({ status: "success", hardware_stop_unconfirmed: [2] })],
  ["sunucu hatası", () => yanit({ detail: "x" }, 500)],
  ["ağ koptu", () => Promise.reject(new Error("ağ"))],
])("KRİTİK: teyit yok (%s) → durdu SAYILMAZ, durum okunmadan ACİL DURDUR'a bırakılır", async (_ad, y) => {
  durdurmaYaniti = y;
  await expect(dene()).resolves.toBe(false);
  expect(durumOkuma()).toBe(0);
});

it("KRİTİK: sunucu yanıt vermezse 3 saniyede vazgeçilir (ACİL DURDUR daha fazla beklemez)", async () => {
  globalThis.fetch = jest.fn((_u: string, init?: { signal?: AbortSignal }) => new Promise((_c, red) => {
    init?.signal?.addEventListener("abort", () => red(new Error("iptal")));
  })) as unknown as typeof fetch;
  let bitti: boolean | null = null;
  void stopForExit().then((r) => { bitti = r; });
  await jest.advanceTimersByTimeAsync(2_900);
  expect(bitti).toBeNull();
  await jest.advanceTimersByTimeAsync(200);
  expect(bitti).toBe(false);
});

it.each([
  ["bobin hâlâ çalışıyor", SUREN],
  ["seans hâlâ sürüyor", { ...BOS, activeTreatment: { isActive: true } }],
  ["kart koptu", { ...BOS, stm: "offline" }],
  ["bobin listesi yok", { stm: "online" }],
  ["durum okunamadı", null],
])("KRİTİK: sunucu onaylasa da taze durum '%s' diyorsa durdu SAYILMAZ", async (_ad, durum) => {
  durumlar = [durum];
  await expect(dene()).resolves.toBe(false);
  expect(durumOkuma()).toBe(EXIT_CHECK_TRIES);
});

it("KRİTİK: bir başlatma yoldayken olağan durdurma denenmez (geç varan başlatmayı yalnız ACİL DURDUR'un kilidi reddeder)", async () => {
  let birak: (y: Yanit) => void = () => undefined;
  const asil = globalThis.fetch;
  globalThis.fetch = jest.fn((url: string, init?: object) =>
    url.endsWith("/coil/batch") ? new Promise<Yanit>((c) => { birak = c; }) : (asil as unknown as (u: string, i?: object) => Promise<Yanit>)(url, init)) as unknown as typeof fetch;
  const baslatma = apiPost("/coil/batch", { action: "start" }, null, { silent: true });
  await expect(dene()).resolves.toBe(false);
  expect(istekler).toEqual([]);
  birak(yanit({ status: "success" }));
  await baslatma;
  await expect(dene()).resolves.toBe(true);
});

it("KRİTİK: geliştirici modülü sürüyorsa denenmez (olağan durdurma modülü bitirmez); modül durunca denenir", async () => {
  await modulApi.baslat();
  istekler = [];
  await expect(dene()).resolves.toBe(false);
  expect(istekler).toEqual([]);
  await modulApi.durdur();
  await expect(dene()).resolves.toBe(true);
});

it("KRİTİK: tanıtım açıkken denenmez — yanıt örnek seansın olurdu", async () => {
  tanitimGecidiKur({ yanitla: () => ({ deger: { status: "success" } }), acilDurdurGecti: () => undefined });
  await expect(dene()).resolves.toBe(false);
  expect(istekler).toEqual([]);
});

describe("ACİL DURDUR'un nedeni", () => {
  const yollar = async (kaynak?: "exit") => {
    const s = performEmergencyStop(kaynak);
    await jest.advanceTimersByTimeAsync(1_000);
    await s;
    return istekler.filter((i) => i.includes("emergency_stop"));
  };
  it("KRİTİK: çıkışta iki istek de nedeni taşır", async () => {
    expect(await yollar("exit")).toEqual(["POST /hardware/emergency_stop?source=exit", "POST /hardware/emergency_stop?source=exit"]);
  });
  it("KARŞIT: düğmeye basılınca adres değişmez", async () => {
    expect(await yollar()).toEqual(["POST /hardware/emergency_stop", "POST /hardware/emergency_stop"]);
  });
});
