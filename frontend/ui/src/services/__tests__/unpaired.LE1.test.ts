// Author: mertaygn, cglrgrkn
/**
 * LE1 (istem 68 · sahip Y329) — "bu cihaz eşleştirilmemiş" sinyali + apiClient yönlendirmesi + LAN öncelikli kod takası + f2 loopback.
 *
 * ÖLÇÜLEN (`7aec3d0f`): backend artık klinik ağındaki eşleştirilmemiş cihaza 401 / 403 + `kod: "eslestirilmemis"` döner. İstemci bunu
 * genel "Sunucu hatası" kutusuna düşürseydi kullanıcı ne yapacağını bilemezdi; kodla eşleştirme de önce Supabase'e gittiği için
 * internetsiz PEMF-Gateway hotspot'unda telefon hiç eşleşemezdi. `backendBuMakinede()` `[::1]` / `127.0.0.2`yi tanımıyordu.
 * SÖZLEŞME: (1) eşleştirilmemiş reddi → `eslesmeGerekli()` (rehber), genel hata kutusu YOK; başka 401 → eski davranış · (2) kodla
 * eşleştirme ÖNCE bağlı olunan LAN cihazına doğrudan takas (bağlantı DEĞİŞMEZ), kod reddedilirse eski uzak yol · (3) loopback kümesi
 * backend'le aynı.
 */
import { apiGet, apiPost } from "@/services/apiClient";
import * as toastBridge from "@/services/toastBridge";
import { serviceConfig } from "@/services/config";
import {
  ESLESMEMIS_KODU,
  eslesmeDinle,
  eslesmeGerekli,
  eslesmeGerekliMi,
  eslesmeTamam,
  eslesmemisYanitMi,
} from "@/services/pairingState";
import { backendBuMakinede, loopbackHostMu } from "@/services/backendPlace";

function yanit(status: number, govde: unknown) {
  return {
    ok: status < 400,
    status,
    headers: { get: () => null },
    json: async () => govde,
    text: async () => JSON.stringify(govde),
  };
}

beforeEach(() => {
  serviceConfig.apiBaseUrl = "http://192.168.137.1:8000/api";
  serviceConfig.apiToken = "";
  eslesmeTamam();
});
afterEach(() => jest.restoreAllMocks());

describe("eslesmeDurumu", () => {
  it("KRITIK: yalnız 401 / 403 + kod eşleştirilmemiş reddidir", () => {
    expect(eslesmemisYanitMi(401, { kod: ESLESMEMIS_KODU })).toBe(true);
    expect(eslesmemisYanitMi(403, { kod: ESLESMEMIS_KODU, detail: "x" })).toBe(true);
    expect(eslesmemisYanitMi(500, { kod: ESLESMEMIS_KODU })).toBe(false);
    expect(eslesmemisYanitMi(401, { detail: "Gecersiz" })).toBe(false);
    expect(eslesmemisYanitMi(401, null)).toBe(false);
    expect(eslesmemisYanitMi(401, "eslestirilmemis")).toBe(false);
  });

  it("dinleyici durum değişince bir kez çağrılır, aboneliği kaldırılabilir", () => {
    const d = jest.fn();
    const birak = eslesmeDinle(d);
    eslesmeGerekli();
    eslesmeGerekli();
    expect(eslesmeGerekliMi()).toBe(true);
    eslesmeTamam();
    eslesmeTamam();
    expect(d.mock.calls).toEqual([[true], [false]]);
    birak();
    eslesmeGerekli();
    expect(d).toHaveBeenCalledTimes(2);
  });
});

describe("apiClient eşleştirilmemiş reddi", () => {
  it("KRITIK: GET 401 eşleştirilmemiş → sinyal, genel hata kutusu YOK, onHttpError yine bilgilenir", async () => {
    const toast = jest.spyOn(toastBridge, "emitToast").mockImplementation(() => true);
    global.fetch = jest.fn().mockResolvedValue(yanit(401, { detail: "Bu cihaz eşleştirilmemiş", kod: ESLESMEMIS_KODU })) as never;
    const hata = jest.fn();
    expect(await apiGet("/patients", "YEDEK", { onHttpError: hata })).toBe("YEDEK");
    expect(eslesmeGerekliMi()).toBe(true);
    expect(toast).not.toHaveBeenCalled();
    expect(hata).toHaveBeenCalledWith(401, "Bu cihaz eşleştirilmemiş", expect.objectContaining({ kod: ESLESMEMIS_KODU }), expect.objectContaining({ kind: "unpaired" }));
  });

  it("KRITIK: POST 403 eşleştirilmemiş → sinyal, genel hata kutusu YOK", async () => {
    const toast = jest.spyOn(toastBridge, "emitToast").mockImplementation(() => true);
    global.fetch = jest.fn().mockResolvedValue(yanit(403, { detail: "Bu cihaz eşleştirilmemiş", kod: ESLESMEMIS_KODU })) as never;
    expect(await apiPost("/history/delete_bulk", {}, null)).toBeNull();
    expect(eslesmeGerekliMi()).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });

  it("KARSIT: başka 401 (tünel anahtarı) sinyal VERMEZ, eski hata kutusu çıkar", async () => {
    const toast = jest.spyOn(toastBridge, "emitToast").mockImplementation(() => true);
    global.fetch = jest.fn().mockResolvedValue(yanit(401, { detail: "Gecersiz veya eksik API anahtari" })) as never;
    await apiGet("/patients", null);
    await apiPost("/x", {}, null);
    expect(eslesmeGerekliMi()).toBe(false);
    expect(toast).toHaveBeenCalled();
  });

  it("KARSIT: 401 gövdesi JSON değilse akış bozulmaz", async () => {
    jest.spyOn(toastBridge, "emitToast").mockImplementation(() => true);
    global.fetch = jest.fn().mockResolvedValue({ ...yanit(401, null), json: async () => { throw new Error("json"); } }) as never;
    expect(await apiGet("/patients", 7, { silent: true })).toBe(7);
    expect(eslesmeGerekliMi()).toBe(false);
  });

  it("KARSIT: 500'de gövde onHttpError yoksa okunmaz (eski sözleşme)", async () => {
    jest.spyOn(toastBridge, "emitToast").mockImplementation(() => true);
    const json = jest.fn(async () => ({ kod: ESLESMEMIS_KODU }));
    global.fetch = jest.fn().mockResolvedValue({ ...yanit(500, null), json }) as never;
    await apiGet("/patients", null, { silent: true });
    expect(json).not.toHaveBeenCalled();
    expect(eslesmeGerekliMi()).toBe(false);
  });
});

describe("f2 loopback kümesi (backend `loopback_adresi_mi` ile AYNI)", () => {
  it.each([
    ["localhost", true],
    ["127.0.0.1", true],
    ["127.0.0.2", true],
    ["127.255.255.254", true],
    ["[::1]", true],
    ["::1", true],
    ["[0:0:0:0:0:0:0:1]", true],
    ["[::ffff:7f00:1]", true],
    ["[::ffff:127.0.0.1]", true],
    ["[::ffff:7f09:807]", true],
    ["192.168.137.1", false],
    ["128.0.0.1", false],
    ["127.0.0.300", false],
    ["[::ffff:c0a8:105]", false],
    ["[::ffff:192.168.1.5]", false],
    ["[::2]", false],
    ["localhost.evil.com", false],
    ["", false],
  ])("loopbackHostMu(%s) === %s", (h, beklenen) => {
    expect(loopbackHostMu(h)).toBe(beklenen);
  });

  it.each([
    ["http://[::1]:8000/api", true],
    ["http://127.0.0.2:8000/api", true],
    ["http://[::ffff:127.0.0.1]:8000/api", true],
    ["http://192.168.137.1:8000/api", false],
  ])("backendBuMakinede(%s) === %s", (taban, beklenen) => {
    serviceConfig.apiBaseUrl = taban;
    expect(backendBuMakinede()).toBe(beklenen);
  });
});
