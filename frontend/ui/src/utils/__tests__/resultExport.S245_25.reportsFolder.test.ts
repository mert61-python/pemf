// Author: mertaygn, cglrgrkn
/** 2.4.5 #25: bilgisayarda (sunucu bu makinede) CSV'yi sunucu Raporlar klasörüne yazar, adı çağırana bildirilir; hata nedeni yutulmaz. */
const mockPost = jest.fn();
let mockBuMakinede = true;
let mockTanitim = false;
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a) }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockBuMakinede }));
jest.mock("@/services/tourGateway", () => ({ tanitimGecidiAcik: () => mockTanitim }));

import { Platform } from "react-native";
import i18n from "@/i18n";
import { csvIndir } from "@/utils/resultExport";

const tiklanan: string[] = [];
const kaydedildi = jest.fn();
const g = globalThis as any;
const eski = { document: g.document, URL: g.URL };
beforeEach(() => {
  mockBuMakinede = true;
  mockTanitim = false;
  tiklanan.length = 0;
  kaydedildi.mockClear();
  mockPost.mockReset();
  jest.useFakeTimers();
  jest.replaceProperty(Platform, "OS", "web");
  const a: any = { click: () => tiklanan.push(a.download), remove: () => undefined };
  g.document = { createElement: () => a, body: { appendChild: () => undefined } };
  g.URL = { createObjectURL: () => "blob:1", revokeObjectURL: () => undefined };
});
afterEach(() => {
  Object.assign(g, eski);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("KRİTİK: tablo sunucuya gider, Raporlar klasörüne yazılan ad bildirilir; tarayıcı indirmesi YOK", async () => {
  mockPost.mockResolvedValue({ status: "success", ad: "petri-kuyular_1.csv", yol: "C:/Raporlar/petri-kuyular_1.csv" });
  expect(await csvIndir("petri-kuyular.csv", "a;b\r\n", kaydedildi)).toBe(true);
  expect(mockPost).toHaveBeenCalledWith("/history/csv_kaydet", { ad: "petri-kuyular.csv", metin: "a;b\r\n" }, null, expect.objectContaining({ silent: true }));
  expect(kaydedildi).toHaveBeenCalledWith("petri-kuyular_1.csv");
  expect(tiklanan).toEqual([]);
});

it("sunucu adı vermezse istenen ad bildirilir; bildirim istemeyen çağıran da çalışır", async () => {
  mockPost.mockResolvedValue({ status: "success" });
  expect(await csvIndir("f.csv", "a", kaydedildi)).toBe(true);
  expect(kaydedildi).toHaveBeenCalledWith("f.csv");
  expect(await csvIndir("f.csv", "a")).toBe(true);
});

it("KRİTİK: yazılamazsa sunucunun nedeni döner (sessiz başarı / ikinci kopya YOK); nedensiz hatada genel ileti", async () => {
  mockPost.mockImplementation(async (_y: string, _g: unknown, yedek: unknown, o: any) => { o.onHttpError(500, "Diskte yer yok."); return yedek; });
  expect(await csvIndir("f.csv", "a", kaydedildi)).toBe("Diskte yer yok.");
  mockPost.mockImplementation(async (_y: string, _g: unknown, yedek: unknown, o: any) => { o.onHttpError(500, undefined); return yedek; });
  expect(await csvIndir("f.csv", "a", kaydedildi)).toBe(i18n.t("seans.indir.hata"));
  expect(kaydedildi).not.toHaveBeenCalled();
  expect(tiklanan).toEqual([]);
});

it("KARŞIT: sunucu 'uzak' derse, sunucu başka makinedeyse ve tanıtımda tarayıcı indirmesi sürer", async () => {
  mockPost.mockResolvedValue({ status: "uzak" });
  expect(await csvIndir("f.csv", "a", kaydedildi)).toBe(true);
  expect(mockPost).toHaveBeenCalledTimes(1);
  mockBuMakinede = false;
  expect(await csvIndir("g.csv", "a", kaydedildi)).toBe(true);
  mockBuMakinede = true;
  mockTanitim = true;
  expect(await csvIndir("h.csv", "a", kaydedildi)).toBe(true);
  expect(mockPost).toHaveBeenCalledTimes(1); // tanıtımda örnek tablo gerçek klasöre yazılmaz
  expect(tiklanan).toEqual(["f.csv", "g.csv", "h.csv"]);
  expect(kaydedildi).not.toHaveBeenCalled();
});
