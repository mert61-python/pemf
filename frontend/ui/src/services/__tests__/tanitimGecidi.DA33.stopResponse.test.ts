// Author: mertaygn, cglrgrkn
/**
 * DA-33 (INC-A-75 GUV-1 / TD-G84-4) — gerçekte başlatma uçuştayken basılan Durdur'un yinelemesi, arada açılan tanıtımda örnek seans varsa hem
 * örneğe hem gerçeğe gider. Çağıran örneğin "başarı"sını görüyordu; gerçek kart durduğunu doğrulamasa da (409, 5xx, bağlantı yok) ekranda
 * hiçbir şey çıkmıyordu. SÖZLEŞME: gerçek yanıt okunur; doğrulanmazsa tanıtım kapanır ve "Durdurma onaylanamadı" uyarısı BİR kez çıkar.
 * GERÇEK: apiClient · geçit · tanıtım deposu · teyit kuralı. SAHTE: sunucu, telefonun uyarı penceresi.
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.20:8000/api", bridgeBaseUrl: "", websocketUrl: "ws://x", apiToken: "A" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: () => true }));

import { Alert } from "react-native";
import { apiPost } from "@/services/apiClient";
import { durdurmaOnaylandi } from "@/services/durdurmaTeyidi";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import trKontrol from "@/i18n/tr/kontrol.json";
import trSeans from "@/i18n/tr/seans.json";

const yanit = (durum: number, govde: unknown) => new Response(typeof govde === "string" ? govde : JSON.stringify(govde), { status: durum });
const fetchMock = jest.fn(async (): Promise<Response> => yanit(200, { status: "success" }));
const uyari = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
const BASLIK = trKontrol.ekran.durdurmaOnaylanamadi;
const bekle = () => new Promise((r) => setTimeout(r, 0));
let an = 1_000_000;

/** Gerçek başlatma ağa çıktı → tanıtım ve örnek seans açıldı → Durdur (Kontrol: seans + bobinler). */
async function durdur(cevap: () => Promise<Response>, govde: "ikisi" | "seans" = "ikisi") {
  fetchMock.mockImplementation(async () => yanit(200, { status: "success" }));
  await apiPost("/session/start", { duration_minutes: 5 }, null, { silent: true });
  expect(tanitimDeposu.ac(null)).toBeNull();
  await apiPost("/session/start", { duration_minutes: 5 }, null, { silent: true });
  fetchMock.mockImplementation(cevap);
  const sonuc = await apiPost("/session/stop", {}, null, { durdurma: true });
  if (govde === "ikisi" && tanitimDeposu.acikMi()) await apiPost("/coil/batch", { coil_ids: [1], start: false }, null, { durdurma: true });
  return sonuc;
}

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  fetchMock.mockReset().mockImplementation(async () => yanit(200, { status: "success" }));
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(Date, "now").mockImplementation(() => an);
  uyari.mockClear();
  an += 3_600_000;
  tanitimDeposu.kapat("kullanici");
});

it.each<[string, () => Promise<Response>, string]>([
  ["409 teyitsiz bobin", async () => yanit(409, { status: "hardware_stop_unconfirmed", hardware_stop_unconfirmed: [3] }), trKontrol.ekran.durdurmaOnaylanamadiGovde],
  ["200 ama teyitsiz bobin listesi", async () => yanit(200, { status: "ok", hardware_stop_unconfirmed: [3] }), trKontrol.ekran.durdurmaOnaylanamadiGovde],
  ["503", async () => yanit(503, { detail: "x" }), trKontrol.ekran.durdurmaOnaylanamadiGovde],
  ["502 ama gövde 'success' (aradaki vekil sunucu)", async () => yanit(502, { status: "success" }), trKontrol.ekran.durdurmaOnaylanamadiGovde],
  ["okunamayan gövde", async () => yanit(200, "<html>"), trKontrol.ekran.durdurmaOnaylanamadiGovde],
  ["bağlantı yok", async () => { throw new TypeError("Failed to fetch"); }, trSeans.denetim.sunucuyaUlasilamadi],
])("KRİTİK: gerçek kart %s → tanıtım kapanır, uyarı BİR kez; çağıran yine örnek yanıtı görür", async (_ad, cevap, govde) => {
  expect(await durdur(cevap)).toMatchObject({ status: "success", tanitim: true });
  await bekle();
  expect(uyari.mock.calls).toEqual([[BASLIK, govde]]);
  expect([tanitimDeposu.acikMi(), tanitimDeposu.durum().sonKapanis]).toEqual([false, "durdurmaTeyitsiz"]);
});

it.each<[string, object]>([
  ["seans durdu", { status: "success" }],
  ["açık seans yoktu, STOP yine gitti", { status: "ok" }],
])("doğrulandıysa (%s) uyarı çıkmaz, tanıtım sürer", async (_ad, govde) => {
  await durdur(async () => yanit(200, govde), "seans");
  await bekle();
  expect(uyari).not.toHaveBeenCalled();
  expect(tanitimDeposu.acikMi()).toBe(true);
});

it("KRİTİK SIRA: gerçek yanıt tanıtım kapandıktan SONRA gelirse uyarı yine çıkar; 8 sn sonraki yeni durdurma yeniden uyarır", async () => {
  let coz: (r: Response) => void = () => {};
  await durdur(() => new Promise((c) => (coz = c)), "seans");
  tanitimDeposu.kapat("kullanici");
  coz(yanit(409, {}));
  await bekle();
  expect(uyari).toHaveBeenCalledTimes(1);
  expect(tanitimDeposu.durum().sonKapanis).toBe("kullanici");
  an += 7_999;
  await durdur(async () => yanit(409, {}), "seans");
  await bekle();
  expect(uyari).toHaveBeenCalledTimes(1);
  an += 1;
  await durdur(async () => yanit(409, {}), "seans");
  await bekle();
  expect(uyari).toHaveBeenCalledTimes(2);
});

it("teyit kuralı: yalnız AÇIK onay; bir satır bile onaysızsa ya da liste doluysa teyit yok; bilerek kapalı ESP yuvası alarm değildir", () => {
  const evet = [{ status: "success" }, { status: "devre_disi" }, { status: "ok" }, { status: "ok", hardware_stop_unconfirmed: [] },
    { status: "success", results: [{ status: "success" }, { status: "devre_disi" }] }];
  const hayir = [null, {}, { status: "mqtt_unavailable" }, { status: "ok", hardware_stop_unconfirmed: [2] },
    { status: "success", results: [{ status: "success" }, { status: "stm_unavailable" }] }, { status: "success", results: [null] }, { status: "x", results: [] }];
  expect([evet.map(durdurmaOnaylandi), hayir.map(durdurmaOnaylandi)]).toEqual([evet.map(() => true), hayir.map(() => false)]);
});
