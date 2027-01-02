// Author: mertaygn, cglrgrkn
/**
 * 164-D (6) · Y885 — kart yazılımı yazılırken verilen ACİL DURDUR teyit alamaz. Eski uyarı «cihazı güç düğmesinden kapatın» diyordu; yazma sırasında
 * gücü kesmek kartı yarım yazılımla bırakır. Yeni gövde YALNIZ her şey kesinse gösterilir; en küçük kuşkuda eski uyarı kalır.
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { bridgeBaseUrl: "https://tunnel.example/api" } }));

import { apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { estopWarning } from "@/services/estopWarning";
import { setLiveStateReader } from "@/services/liveState";
import { KRITIK_YEDEK, kritikMetin } from "@/i18n/critical";

const UPDATING = "guvenlik.acilDurdur.kartYaziliyorGovde" as const;
const OLD = { baslik: kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), govde: kritikMetin("guvenlik.acilDurdur.teyitsizGovde") };
const NEW = { baslik: OLD.baslik, govde: kritikMetin(UPDATING) };
const SURE = { confirmed: false, kartReddetti: false, kartYaziliyor: true, calisiyordu: false };

let clear: (() => void) | undefined;
const live = (durum: unknown, connected = true) => {
  clear = setLiveStateReader(() => ({ connected, unreachable: !connected, snapshot: { kartGuncelleme: durum === undefined ? undefined : { kod: null, durum } } as never }));
};
afterEach(() => {
  clear?.();
  clear = undefined;
});

it("metin sahibin onayladığı metin; yedek tabloda iki dilde de var", () => {
  expect(KRITIK_YEDEK.tr[UPDATING]).toBe(
    "Kart yazılımı güncelleniyor, kart bu yüzden yanıt veremedi. Bobinler güncellemeden önce kapatıldı, yeni başlatma kilitlendi. USB kablosunu çıkarmayın, güncellemenin bitmesini bekleyin. Bobinlerin çalıştığını fark ederseniz cihazı güç düğmesinden kapatın.",
  );
  expect(KRITIK_YEDEK.en[UPDATING]).toMatch(/being updated.*turned off before the update.*Do not unplug the USB cable.*coils running.*power button/);
});

it("KRİTİK: sunucu yazıyor dedi + bir şey çalışmıyordu + bağlantı canlı + durum güncelleniyor → yeni gövde, başlık aynı", () => {
  live("guncelleniyor");
  expect(estopWarning(SURE)).toEqual(NEW);
});

it.each([
  ["kart reddetti", { kartReddetti: true }],
  ["sunucu yazıyor demedi", { kartYaziliyor: undefined }],
  ["durdurma anında çalışıyordu", { calisiyordu: true }],
  ["çalışıp çalışmadığı okunamadı", { calisiyordu: null }],
  ["eski sunucu çalışma bilgisini göndermiyor", { calisiyordu: undefined }],
])("KARŞIT: %s → bugünkü uyarı", (_ad, fark) => {
  live("guncelleniyor");
  const expected = "kartReddetti" in fark
    ? { baslik: kritikMetin("guvenlik.acilDurdur.kartRedBaslik"), govde: kritikMetin("guvenlik.acilDurdur.kartRedGovde") }
    : OLD;
  expect(estopWarning({ ...SURE, ...fark })).toEqual(expected);
});

it.each(["yarim_kaldi", "basarisiz", "guncellenecek", "uyumlu", "eski_surumle", "internet_bekleniyor", null, undefined])(
  "KARŞIT: kart durumu %s → bugünkü uyarı",
  (durum) => {
    live(durum);
    expect(estopWarning(SURE)).toEqual(OLD);
  },
);

it("KARŞIT: bağlantı kopuk (son bilinen durum güncelleniyor) ya da canlı veri hiç yok → bugünkü uyarı", () => {
  live("guncelleniyor", false);
  expect(estopWarning(SURE)).toEqual(OLD);
  clear!();
  expect(estopWarning(SURE)).toEqual(OLD);
});

describe("performEmergencyStop sunucunun «yazılıyor» bilgisini taşır", () => {
  const reply = (firmwareYakiliyor?: boolean) => ({ confirmed: false, stmKartYaniti: null, calisiyordu: false, ...(firmwareYakiliyor === undefined ? {} : { firmwareYakiliyor }) });
  const press = async (first: unknown, second: unknown) => {
    (global as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: first !== null, status: first ? 200 : 503, json: async () => first }));
    (apiPost as jest.Mock).mockReset().mockImplementation(async (p: string) => (p === "/hardware/emergency_stop" ? second : null));
    const r = await performEmergencyStop();
    expect((apiPost as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["/hardware/emergency_stop", "/hardware/command", "/session/stop"]);
    return r.kartYaziliyor === true;
  };

  it.each([
    ["iki yanıt da yazılıyor", reply(true), reply(true), true],
    ["yalnız yedek yol yanıt verdi", null, reply(true), true],
    ["yazma ilk yanıttan önce bitti", reply(false), reply(true), false],
    ["yazma iki yanıt arasında bitti", reply(true), reply(false), false],
    ["eski sunucu (alan yok)", reply(), reply(), false],
    ["sunucuya ulaşılamadı", null, null, false],
  ])("%s", async (_ad, first, second, expected) => {
    expect(await press(first, second)).toBe(expected);
  });
});
