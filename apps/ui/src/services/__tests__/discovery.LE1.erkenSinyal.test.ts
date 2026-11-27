// Author: mertaygn, cglrgrkn
/**
 * LE1 (istem 68 · Y329) — açılışta erken sinyal: sağlık yoklaması geçti ama bu telefon EŞLEŞTİRİLMEMİŞ (LAN `/api/auth/token`
 * 403 + `kod`) ve saklı anahtarı yok → eşleştirme rehberi ilk korunan isteği beklemeden açılır. Saklı anahtar varsa ya da yanıt
 * başka bir red ise (eski backend 404, tünel 403) sinyal YOK (mevcut anahtar korunur — eski sözleşme).
 */
import { checkHealth } from "@/services/discovery";
import { serviceConfig } from "@/services/config";
import { eslesmeGerekliMi, eslesmeTamam } from "@/services/eslesmeDurumu";

function sahte(tokenYaniti: { status: number; govde: unknown }) {
  global.fetch = jest.fn(async (url: string) => {
    if (String(url).endsWith("/api/health")) {
      return { ok: true, status: 200, json: async () => ({ service: "PEMF-Vet", deviceId: "abc" }) };
    }
    return { ok: tokenYaniti.status < 400, status: tokenYaniti.status, json: async () => tokenYaniti.govde };
  }) as never;
}

beforeEach(() => {
  eslesmeTamam();
  serviceConfig.apiToken = "";
});
afterEach(() => jest.restoreAllMocks());

it("KRITIK: anahtarsız telefon + 403 eşleştirilmemiş → rehber sinyali", async () => {
  sahte({ status: 403, govde: { detail: "Bu cihaz eşleştirilmemiş", kod: "eslestirilmemis" } });
  expect(await checkHealth("http://192.168.137.1:8000")).toBe(true);
  expect(eslesmeGerekliMi()).toBe(true);
});

it("KARSIT: saklı anahtar varsa sinyal YOK (geçerliyse çalışır)", async () => {
  serviceConfig.apiToken = "eslesme-anahtari";
  sahte({ status: 403, govde: { kod: "eslestirilmemis" } });
  await checkHealth("http://192.168.137.1:8000");
  expect(eslesmeGerekliMi()).toBe(false);
});

it("KARSIT: eski backend 404 / tünel 403 (kodsuz) / bozuk gövde sinyal VERMEZ", async () => {
  for (const y of [{ status: 404, govde: {} }, { status: 403, govde: { detail: "Token yalniz yerel agdan alinabilir" } }]) {
    sahte(y);
    await checkHealth("http://192.168.137.1:8000");
  }
  global.fetch = jest.fn(async (url: string) =>
    String(url).endsWith("/api/health")
      ? { ok: true, status: 200, json: async () => ({ service: "PEMF-Vet" }) }
      : { ok: false, status: 403, json: async () => { throw new Error("json"); } }) as never;
  await checkHealth("http://192.168.137.1:8000");
  expect(eslesmeGerekliMi()).toBe(false);
});
