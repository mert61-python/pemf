// Author: mertaygn, cglrgrkn
/**
 * BG82 — telefon cihazın kendi ağındayken (internet yok) yanlış / kullanılmış kod: neden internet DEĞİL, kod.
 *
 * ÖLÇÜLEN (GK4 · T12): bağlı cihaz "kod yanlış" (403) dedi, uygulama yanıtı yuttu, buluta sordu ve "İnternetinizi kontrol edin" yazdı. Kod her
 * eşleşmede değiştiği için ikinci telefonu bağlayan herkes takılabilir. SÖZLEŞME: cihazın yanıtı (403 / 429 / 409 / 5xx) nedeniyle söylenir;
 * kod BAŞKA bir cihazın olabilir (çok cihazlı klinik) → 403 / 429'da bulut yine denenir, bulursa eskisi gibi bağlanır.
 * GERÇEK: `pairing` + `discovery.exchangeCodeForToken`; SAHTE: ağ (`korunanFetch`) ve bulut çözümlemesi.
 */
const mockFetch = jest.fn();
const mockCloud = jest.fn();
jest.mock("@/services/plainHttpGate", () => ({
  ...jest.requireActual("@/services/plainHttpGate"),
  korunanFetch: (...a: unknown[]) => mockFetch(...a),
}));
jest.mock("@/services/deviceRegistry", () => ({
  uzakCihaziKodlaCoz: (...a: unknown[]) => mockCloud(...a),
  uzakCihaziKimlikleCoz: jest.fn(),
  getRemoteUrlForDevice: jest.fn(),
}));

import i18n from "i18next";
import { serviceConfig, updateServiceConfig } from "@/services/config";
import { cihazaBaglan, eslesmeMesaji, type EslesmeSonuc } from "@/services/pairing";

const REMOTE = "https://klinik-b.trycloudflare.com";
/** Adres → takas yanıtı; sağlık ucu her cihazda ayakta. */
let replies: Record<string, number>;
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: () => null } });

beforeEach(() => {
  jest.clearAllMocks();
  replies = {};
  updateServiceConfig("http://192.168.137.1:8000");
  mockCloud.mockResolvedValue({ durum: "hata" }); // internet yok
  global.fetch = jest.fn(async () => reply(200, { service: "PEMF-Vet", deviceId: "PEMF-B" })) as unknown as typeof fetch;
  mockFetch.mockImplementation(async (url: string) => {
    if (!url.endsWith("/api/auth/exchange")) return reply(403, { detail: "uzak" });
    const status = replies[url.includes("192.168") ? "lan" : "remote"];
    return reply(status, status === 200 ? { token: "T" } : { detail: "x" });
  });
});
const realFetch = global.fetch;
afterEach(async () => { global.fetch = realFetch; await i18n.changeLanguage("tr"); });

it("KRİTİK: internetsiz klinik ağında yanlış kod (403) → 'Kod geçersiz; … yeni kodu girin' — internetten söz ETMEZ (TR + EN)", async () => {
  replies.lan = 403;
  const result = await cihazaBaglan("K7M2Q9XA");
  expect(eslesmeMesaji(result)).toBe("Kod geçersiz; bilgisayarın ekranındaki yeni kodu girin.");
  await i18n.changeLanguage("en");
  expect(eslesmeMesaji(result)).toBe("Invalid code; enter the new code shown on the computer's screen.");
  // DA-57: kullanıcı BAŞKA cihaza geçiyorsa kod doğru olabilir — o cihaza ancak internetle bakılır.
  expect(eslesmeMesaji(result, { changingDevice: true })).toMatch(/^This code does not belong to the device you are connected to\. .*connect the phone to the internet/);
});

it("internet varken de iki yerde tanınmayan kod aynı nedeni söyler; bulut çözümlemesi patlasa da", async () => {
  replies.lan = 403;
  mockCloud.mockResolvedValue({ durum: "yok" });
  const unknown = await cihazaBaglan("K7M2Q9XA");
  expect(unknown).toEqual({ durum: "kod_gecersiz" });
  // DA-57: internet vardı ve kod hiçbir cihazda yok → başka cihaza geçerken de neden kod, internet değil.
  expect(eslesmeMesaji(unknown, { changingDevice: true })).toBe("Kod geçersiz; bilgisayarın ekranındaki yeni kodu girin.");
  mockCloud.mockRejectedValue(new Error("ağ"));
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "kod_gecersiz", cloudDown: true });
});

it("KRİTİK: bulut kodu BAŞKA cihazda bulursa onun sonucu geçerli (kod bu cihazın değildi)", async () => {
  replies = { lan: 403, remote: 200 };
  mockCloud.mockResolvedValue({ durum: "bulundu", url: REMOTE, device: { device_id: "PEMF-B" } });
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "ok", url: REMOTE, deviceId: "PEMF-B" });
  expect(serviceConfig.apiBaseUrl).toContain("klinik-b");
  updateServiceConfig("http://192.168.137.1:8000");
  mockCloud.mockResolvedValue({ durum: "bayat" });
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "bayat" });
});

it.each<[number, EslesmeSonuc["durum"], RegExp, number]>([
  [429, "cok_deneme", /Çok fazla yanlış kod denendi\. Bir dakika bekleyin/, 1],
  [409, "kayit_dolu", /Eşleşmiş cihazlar.*kullanılmayan/, 0], // kod BU cihazındı: bulutta aranmaz
  [503, "cihaz_tamamlayamadi", /Cihaz eşleştirmeyi tamamlayamadı/, 0],
  [500, "cihaz_tamamlayamadi", /Cihaz eşleştirmeyi tamamlayamadı/, 0],
])("cihaz %i derse neden o söylenir (%s), internet suçlanmaz", async (status, durum, message, cloudCalls) => {
  replies.lan = status;
  const result = await cihazaBaglan("K7M2Q9XA");
  expect(result).toEqual({ durum });
  expect(eslesmeMesaji(result)).toMatch(message);
  expect(eslesmeMesaji(result)).not.toMatch(/internet/i);
  expect(mockCloud).toHaveBeenCalledTimes(cloudCalls);
});

it("KARŞIT: cihaz hiç yanıt vermezse ya da uç yoksa (404) eski yol: buluta ulaşılamadı", async () => {
  replies.lan = 404;
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "hata" });
  mockFetch.mockRejectedValue(new Error("Network request failed"));
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "hata" });
});

it.each([403, 429, 503])("KARŞIT (A-52): UZAK cihazın reddi (%i) eskisi gibi — ileti bağlantının önceki cihazda kaldığını söyleyebilsin", async (status) => {
  replies = { lan: 403, remote: status };
  mockCloud.mockResolvedValue({ durum: "bulundu", url: REMOTE, device: { device_id: "PEMF-B" } });
  expect(await cihazaBaglan("K7M2Q9XA")).toEqual({ durum: "kod_reddedildi" });
  expect(serviceConfig.apiBaseUrl).toContain("192.168.137.1");
});
