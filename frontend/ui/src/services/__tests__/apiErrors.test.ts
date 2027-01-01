// Author: mertaygn, cglrgrkn
/** Hata yanıtının tek sınıflayıcısı: karar durum + koda göre, metne göre değil (2.4.5 · Y839). */
import i18n from "i18next";
import { apiDelete, apiGet, apiPost, type ApiOpts } from "@/services/apiClient";
import { onRefusal } from "@/services/accessInfo";
import { classifyApiError, readApiError, receiveApiError } from "@/services/apiErrors";
import { serviceConfig } from "@/services/config";
import { ESLESMEMIS_KODU, eslesmeGerekliMi, eslesmeTamam } from "@/services/pairingState";
import * as toastBridge from "@/services/toastBridge";

const headers = (h: Record<string, string> = {}) => ({ get: (k: string) => h[k] ?? null }) as unknown as Headers;
const NO_ROUTE = "Cihazdaki sürüm bu işlemi tanımıyor. Bilgisayardaki uygulamayı güncelleyip yeniden deneyin.";
const MODULE = { code: "module_not_licensed", reason: "clinic_not_licensed", module: "yara", message: "Kliniğinizde yok." };
const MODULE_TEXT = "Yara kapanma analizi kliniğinizde yok. Klinik yöneticinizle görüşün.";
let toast: jest.SpyInstance;
beforeEach(() => { toast = jest.spyOn(toastBridge, "emitToast").mockReturnValue(true); jest.spyOn(console, "error").mockImplementation(() => undefined); serviceConfig.apiBaseUrl = "http://127.0.0.1:18080/api"; eslesmeTamam(); });
afterEach(() => jest.restoreAllMocks());

it.each<[string, number, unknown, string, string | null]>([
  ["modül kapalı", 402, { detail: MODULE }, "access", MODULE_TEXT],
  ["giriş gerekli", 401, { detail: { code: "sign_in_required" } }, "access", "Bu işlem için giriş yapmanız gerekiyor. Ayarlar’daki Çıkış Yap’a basıp yeniden giriş yapın."],
  ["jeton", 402, { detail: "Jetonunuz yetersiz." }, "credit", "Jetonunuz yetersiz."],
  ["kodu durumuyla tutmayan ret", 403, { detail: MODULE }, "other", null],
  ["eşleşmemiş", 401, { kod: ESLESMEMIS_KODU, detail: "Bu cihaz eşleştirilmemiş" }, "unpaired", "Bu cihaz eşleştirilmemiş"],
  ["tünel anahtarı", 401, { detail: "Geçersiz anahtar" }, "other", "Geçersiz anahtar"],
  ["kayıt yok", 404, { detail: " Kayıt silinmedi: bulunamadı ya da size ait değil. " }, "notFound", "Kayıt silinmedi: bulunamadı ya da size ait değil."],
  ["uç yok (çerçeve)", 404, { detail: "Not Found" }, "noRoute", NO_ROUTE],
  ["uç yok (gövdesiz)", 404, undefined, "noRoute", NO_ROUTE],
  ["uç başka yöntemle var", 405, { detail: "Method Not Allowed" }, "noRoute", NO_ROUTE],
  ["alan listesi", 422, { detail: [{ msg: "field required" }] }, "other", null],
  ["sunucu", 500, null, "other", null],
])("%s (%i) → %s", (_n, status, body, kind, text) => {
  expect(classifyApiError(status, body)).toMatchObject({ kind, text, status, code: kind === "access" ? expect.any(String) : null });
});

it("KRİTİK: karar metne göre değişmez: jetonun 402'si modülden söz etse de jetondur, erişim reddi sunucunun metnini değil kilidin cümlesini yazar", () => {
  expect(classifyApiError(402, { detail: "module_not_licensed Bu modül kliniğinizde yok" }).kind).toBe("credit");
  expect(classifyApiError(402, { detail: { ...MODULE, message: "Not Found" } })).toMatchObject({ kind: "access", text: MODULE_TEXT, refusal: { module: "yara" } });
});

it("makine kodu başlıktan okunur; başlık okunamazsa durum ve gövde yeter", () => {
  expect(readApiError({ status: 422, headers: headers({ "X-PEMF-Neden": "goruntu_turu" }) }, { detail: "x" })).toMatchObject({ kind: "other", code: "goruntu_turu" });
  expect(readApiError({ status: 422, headers: { get: () => { throw new Error("yok"); } } as unknown as Headers }, null).code).toBeNull();
  expect(readApiError({ status: 422 } as Response, null).code).toBeNull();
});

it("kendi isteğini yapan yol: erişim reddi hak bilgisini yeniletir, eşleşme reddi rehberi açar, başkası ikisini de yapmaz", () => {
  const heard = jest.fn();
  const stop = onRefusal(heard);
  receiveApiError({ status: 500, headers: headers() }, null);
  expect([heard.mock.calls.length, eslesmeGerekliMi()]).toEqual([0, false]);
  receiveApiError({ status: 402, headers: headers() }, { detail: MODULE });
  expect([heard.mock.calls.length, eslesmeGerekliMi()]).toEqual([1, false]);
  receiveApiError({ status: 401, headers: headers() }, { kod: ESLESMEMIS_KODU });
  expect([heard.mock.calls.length, eslesmeGerekliMi()]).toEqual([1, true]);
  stop();
});

describe.each<[string, (o?: ApiOpts) => Promise<unknown>, string]>([
  ["GET", (o) => apiGet("/x", null, o), "Sunucu ile iletişimde bir sorun oluştu."],
  ["POST", (o) => apiPost("/x", {}, null, o), "Veritabanı dolu."],
  ["DELETE", (o) => apiDelete("/x", null, o), "Sunucuda kayıt silinirken bir hata oluştu."],
])("apiClient %s", (_m, send, generic) => {
  const answer = (status: number, body: unknown) => { global.fetch = jest.fn(async () => ({ ok: false, status, headers: headers(), json: async () => body, text: async () => "" })) as unknown as typeof fetch; };
  it("KRİTİK: erişim reddi ve 404 «Sunucu Hatası» diye başlamaz, cümlesi tek başına yazar", async () => {
    answer(402, { detail: MODULE });
    await send();
    answer(404, { detail: "Kayıt bulunamadı." });
    await send();
    answer(404, { detail: "Not Found" });
    await send();
    expect(toast.mock.calls.map((c) => c.slice(0, 2))).toEqual([[MODULE_TEXT, "error"], ["Kayıt bulunamadı.", "error"], [NO_ROUTE, "error"]]);
  });
  it("KRİTİK: meşguliyet (409) arıza değildir — gerekçesi yazılan istekte cümlesi tek başına yazar", async () => {
    answer(409, { detail: "AI Pro kamerayı şu anda kullanıyor." });
    await send();
    expect(toast.mock.calls.map((c) => c[0])).toEqual([_m === "POST" ? "AI Pro kamerayı şu anda kullanıyor." : `Sunucu Hatası: ${generic}`]);
    toast.mockClear();
    answer(409, {}); // gerekçe yoksa genel cümle
    await send();
    expect(toast.mock.calls[0][0]).toMatch(/^Sunucu Hatası: /);
  });
  it("öteki ret bugünkü gibi; sessizken hiçbiri yazmaz; çağırana sınıfı verilir", async () => {
    answer(507, { detail: "Veritabanı dolu." });
    await send();
    expect(toast.mock.calls.map((c) => c[0])).toEqual([`Sunucu Hatası: ${generic}`]);
    toast.mockClear();
    const onHttpError = jest.fn();
    const heard = jest.fn();
    const stop = onRefusal(heard);
    answer(402, { detail: MODULE });
    await send({ silent: true, onHttpError });
    stop();
    expect(heard).toHaveBeenCalledTimes(1); // eldeki hak bilgisi yenilenir
    expect(toast).not.toHaveBeenCalled();
    expect(onHttpError).toHaveBeenCalledWith(402, MODULE_TEXT, { detail: MODULE }, expect.objectContaining({ kind: "access" }));
  });
});

it("eşleşme reddinin cümlesi yoksa da rehber açılır, aynı uç yeniden sorulmadan aynı ret döner", async () => {
  global.fetch = jest.fn(async () => ({ ok: false, status: 401, headers: headers(), json: async () => ({ kod: ESLESMEMIS_KODU }) })) as unknown as typeof fetch;
  const onHttpError = jest.fn();
  await apiGet("/eslesmesiz", null, { onHttpError });
  await apiGet("/eslesmesiz", null, { onHttpError });
  expect([eslesmeGerekliMi(), (global.fetch as jest.Mock).mock.calls.length]).toEqual([true, 1]);
  expect(onHttpError.mock.calls.map((c) => [c[0], c[1], c[3].kind])).toEqual([[401, undefined, "unpaired"], [401, undefined, "unpaired"]]);
});

it("bildirim katmanı yoksa ret uygulama içi pencerede yazar; işin hatası kaydedilir", async () => {
  const alert = jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native").Alert, "alert").mockImplementation(() => undefined);
  const noted = jest.spyOn(toastBridge, "noteJobError");
  global.fetch = jest.fn(async () => ({ ok: false, status: 404, headers: headers(), json: async () => ({ detail: "Kayıt bulunamadı." }) })) as unknown as typeof fetch;
  await apiPost("/x", {}, null, { job: "is" });
  expect(noted).toHaveBeenCalledWith("is", "Kayıt bulunamadı.");
  toast.mockReturnValue(false);
  await apiPost("/x", {}, null);
  expect(alert).toHaveBeenCalledWith(i18n.t("ortak.hata.yapilamadi"), "Kayıt bulunamadı.");
});
