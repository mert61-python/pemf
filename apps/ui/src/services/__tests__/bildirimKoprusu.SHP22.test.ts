// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — expo-notifications köprüsü: YALNIZ Android yükler · üç kanal (Güvenlik HIGH sesli · Seans DEFAULT · Bilgi LOW sessiz) ·
 * izin durumları · yerel bildirim (identifier + channelId; bulut push YOK) · dokunma hedefi süzülür · HİÇBİR işlev fırlatmaz.
 * Gerçek paket teste YÜKLENMEZ (import yan etkisi) — sahte modül argümanla; varsayılan yükleme kolu `jest.mock` ile.
 */
import {
  __koprusuSifirla,
  bildirimGoster,
  bildirimKaldir,
  dokunmaDinle,
  expoBildirimModulu,
  izinDurumu,
  izinIste,
  kanallariKur,
  type ExpoBildirimModulu,
} from "@/services/bildirimKoprusu";
import { bildirimTanimlayici } from "@/services/cihazBildirimi";

type Sahte = ExpoBildirimModulu & {
  setNotificationHandler: jest.Mock;
  setNotificationChannelAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
  cancelScheduledNotificationAsync: jest.Mock;
  dismissNotificationAsync: jest.Mock;
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
  addNotificationResponseReceivedListener: jest.Mock;
};

function sahte(over: Record<string, unknown> = {}) {
  const dinleyiciler: ((y: unknown) => void)[] = [];
  const m = {
    AndroidImportance: { HIGH: 6, DEFAULT: 5, LOW: 4 },
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    scheduleNotificationAsync: jest.fn(async () => "x"),
    cancelScheduledNotificationAsync: jest.fn(async () => undefined),
    dismissNotificationAsync: jest.fn(async () => undefined),
    getPermissionsAsync: jest.fn(async () => ({ granted: false, status: "undetermined" })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true, status: "granted" })),
    addNotificationResponseReceivedListener: jest.fn((fn: (y: unknown) => void) => {
      dinleyiciler.push(fn);
      return { remove: jest.fn() };
    }),
    ...over,
  } as unknown as Sahte;
  return { m, dinleyiciler };
}
const t = (k: string) => `T(${k})`;

beforeEach(() => {
  __koprusuSifirla();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it("paket YALNIZ Android'de yüklenir (bir kez); web / iOS null", () => {
  expect(expoBildirimModulu("web")).toBeNull();
  expect(expoBildirimModulu("ios")).toBeNull();
  // isolateModules + doMock (dosya düzeyi jest.mock doMock'u GÖLGELER — hafıza notu): gerçek paket yüklenmez.
  jest.isolateModules(() => {
    jest.doMock("expo-notifications", () => ({ __esModule: true, sahte: true }));
    const k = require("@/services/bildirimKoprusu");
    const a = k.expoBildirimModulu("android") as { sahte: boolean };
    expect(a.sahte).toBe(true);
    expect(k.expoBildirimModulu("android")).toBe(a);
  });
});

it("paket yüklenemezse null (zil sürer)", () => {
  jest.isolateModules(() => {
    jest.doMock("expo-notifications", () => {
      throw new Error("yerel modül yok");
    });
    const k = require("@/services/bildirimKoprusu");
    expect(k.expoBildirimModulu("android")).toBeNull();
  });
});

it("KRİTİK (BLD-K): üç kanal — Güvenlik HIGH + titreşim, Seans DEFAULT, Bilgi LOW sessiz; adlar kullanıcının dilinde", async () => {
  const { m } = sahte();
  expect(await kanallariKur(t, m)).toBe(true);
  expect(m.setNotificationChannelAsync.mock.calls).toEqual([
    ["pemf-guvenlik", { name: "T(bildirim.kanal.guvenlik)", importance: 6, vibrationPattern: [0, 400, 200, 400], bypassDnd: false }],
    ["pemf-seans", { name: "T(bildirim.kanal.seans)", importance: 5 }],
    ["pemf-bilgi", { name: "T(bildirim.kanal.bilgi)", importance: 4, sound: null }],
  ]);
  const h = (m.setNotificationHandler.mock.calls[0][0] as { handleNotification: () => Promise<unknown> }).handleNotification;
  expect(await h()).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false });
  expect(await kanallariKur(t, null)).toBe(false);
  const { m: bozuk } = sahte({ setNotificationChannelAsync: jest.fn(async () => Promise.reject(new Error("x"))) });
  expect(await kanallariKur(t, bozuk)).toBe(false);
});

it("izin durumu: verildi / reddedildi / sorulmadi / desteklenmiyor; hata → sorulmadi", async () => {
  const { m } = sahte();
  expect(await izinDurumu(m)).toBe("sorulmadi");
  expect(await izinIste(m)).toBe("verildi");
  m.getPermissionsAsync.mockResolvedValueOnce({ status: "granted" } as never);
  expect(await izinDurumu(m)).toBe("verildi");
  m.getPermissionsAsync.mockResolvedValueOnce({ granted: false, status: "denied", canAskAgain: false });
  expect(await izinDurumu(m)).toBe("reddedildi");
  // INC-D-53 (PLT-5): Android ilk retten sonra bir kez daha sordurur (`canAskAgain`) → uygulama içinden yeniden istenebilir kalmalı
  m.getPermissionsAsync.mockResolvedValueOnce({ granted: false, status: "denied", canAskAgain: true });
  expect(await izinDurumu(m)).toBe("sorulmadi");
  m.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, status: "denied", canAskAgain: true } as never);
  expect(await izinIste(m)).toBe("sorulmadi");
  m.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, status: "denied" } as never);
  expect(await izinIste(m)).toBe("reddedildi");
  m.requestPermissionsAsync.mockResolvedValueOnce(null as never);
  expect(await izinIste(m)).toBe("sorulmadi");
  m.getPermissionsAsync.mockRejectedValueOnce(new Error("x"));
  expect(await izinDurumu(m)).toBe("sorulmadi");
  m.requestPermissionsAsync.mockRejectedValueOnce(new Error("x"));
  expect(await izinIste(m)).toBe("sorulmadi");
  expect(await izinDurumu(null)).toBe("desteklenmiyor");
  expect(await izinIste(null)).toBe("desteklenmiyor");
});

it("KRİTİK: yerel bildirim identifier + channelId ile (aynı kimlik değiştirir); hata false, fırlatmaz", async () => {
  const { m } = sahte({ getPermissionsAsync: jest.fn(async () => ({ granted: true, status: "granted" })) });
  const k = { identifier: "pemf-a-1", kanalId: "pemf-guvenlik", kanal: "guvenlik" as const, baslik: "B", govde: "G", hedef: "kontrol" as const };
  expect(await bildirimGoster(k, m)).toBe(true);
  expect(m.scheduleNotificationAsync).toHaveBeenCalledWith({
    identifier: "pemf-a-1",
    content: { title: "B", body: "G", data: { hedef: "kontrol", kanal: "guvenlik" } },
    trigger: { channelId: "pemf-guvenlik" },
  });
  // BLD-9 (INC-D-77): gecikmeli haber telefonun kendi alarmıyla, AYNI kanalda, bir kez
  expect(await bildirimGoster(k, m, 30)).toBe(true);
  expect(m.scheduleNotificationAsync.mock.calls[1][0]).toMatchObject({
    identifier: "pemf-a-1",
    trigger: { channelId: "pemf-guvenlik", type: "timeInterval", seconds: 30, repeats: false },
  });
  m.scheduleNotificationAsync.mockRejectedValueOnce(new Error("x"));
  expect(await bildirimGoster(k, m)).toBe(false);
  expect(await bildirimGoster(k, null)).toBe(false);
});

it("KRİTİK (INC-D-77 (6)): izin yokken 'gösterildi' DEMEZ (Android haberi sessizce atar); izin okunamazsa yine dener", async () => {
  const k = { identifier: "i", kanalId: "pemf-bilgi", kanal: "bilgi" as const, baslik: "b", govde: "g", hedef: "kontrol" as const };
  const { m } = sahte();
  expect(await bildirimGoster(k, m)).toBe(false);
  expect(m.scheduleNotificationAsync).not.toHaveBeenCalled();
  m.getPermissionsAsync.mockRejectedValueOnce(new Error("x"));
  expect(await bildirimGoster(k, m)).toBe(true);
});

it("dokunma: yalnız bilinen hedef iletilir; dinleme bırakılır; modül yoksa / dinleyici atarsa no-op", () => {
  const { m, dinleyiciler } = sahte();
  const hedefler: string[] = [];
  const birak = dokunmaDinle((h) => hedefler.push(h), m);
  for (const h of ["kontrol", "eslesme", "gecmis", "baska", undefined])
    dinleyiciler[0]({ notification: { request: { content: { data: { hedef: h } } } } });
  dinleyiciler[0](null);
  expect(hedefler).toEqual(["kontrol", "eslesme", "gecmis"]);
  birak();
  const kayit = m.addNotificationResponseReceivedListener.mock.results[0].value as { remove: jest.Mock };
  expect(kayit.remove).toHaveBeenCalled();
  expect(dokunmaDinle(() => undefined, null)()).toBeUndefined();
  const { m: bozuk } = sahte({
    addNotificationResponseReceivedListener: jest.fn(() => {
      throw new Error("x");
    }),
  });
  expect(dokunmaDinle(() => undefined, bozuk)()).toBeUndefined();
});

it("varsayılan modül (jest platformu Android değil) → hepsi sessiz no-op", async () => {
  const k = { identifier: "i", kanalId: "pemf-seans", kanal: "seans" as const, baslik: "b", govde: "g", hedef: "kontrol" as const };
  expect(await kanallariKur(t)).toBe(false);
  expect(await izinDurumu()).toBe("desteklenmiyor");
  expect(await izinIste()).toBe("desteklenmiyor");
  expect(await bildirimGoster(k)).toBe(false);
  expect(dokunmaDinle(() => undefined)()).toBeUndefined();
});

describe("bildirimKaldir (BLD-9, D:G6a2)", () => {
  const sirala: string[] = [];
  const kopru = (dismissNotificationAsync: jest.Mock) =>
    ({
      dismissNotificationAsync: async (id: string) => { sirala.push(`kaldir ${id}`); await dismissNotificationAsync(id); },
      cancelScheduledNotificationAsync: async (id: string) => { sirala.push(`alarm ${id}`); },
    }) as unknown as ExpoBildirimModulu;

  it("KRİTİK: ÖNCE bekleyen alarmı iptal eder, sonra AYNI tanımlayıcıyla gösterileni kaldırır; modül yoksa no-op", async () => {
    const kaldir = jest.fn(async () => undefined);
    await expect(bildirimKaldir("yerel-baglanti", kopru(kaldir))).resolves.toBe(true);
    expect(kaldir).toHaveBeenCalledWith(bildirimTanimlayici("yerel-baglanti"));
    expect(sirala).toEqual(["alarm pemf-yerel-baglanti", "kaldir pemf-yerel-baglanti"]);
    expect(bildirimTanimlayici("yerel-baglanti")).toBe("pemf-yerel-baglanti");
    await expect(bildirimKaldir("yerel-baglanti", null)).resolves.toBe(false);
    await expect(bildirimKaldir("yerel-baglanti")).resolves.toBe(false); // varsayılan modül (jest: Android değil)
  });

  it("kaldırılamazsa fırlatmaz, günlüğe yazar", async () => {
    const uyari = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(bildirimKaldir("x", kopru(jest.fn(async () => { throw new Error("yok"); })))).resolves.toBe(false);
    expect(uyari).toHaveBeenCalledTimes(1);
    uyari.mockRestore();
  });
});
