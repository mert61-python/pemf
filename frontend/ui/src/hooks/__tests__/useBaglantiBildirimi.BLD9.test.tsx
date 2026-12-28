// Author: mertaygn, cglrgrkn
/**
 * BLD-9 (Y567; INC-D-77 (2), D:G6b) — seans sürerken telefon cihazla bağlantısını kaybetti / geri kazandı.
 *
 * ⚠️ Haber YALNIZ seans izleme hizmeti çalışırken kurulur (DA-30 / BLD-12; INC-D-81 (2)): yeniden bağlanmanın bütün yolları JavaScript
 * zamanlayıcısıdır ve hizmet yokken uygulama arkadayken ilerlemez → kopma da dönüş de görülmez. Dosyanın sonundaki testler hizmet YOKKEN
 * hiçbir alarm kurulmadığını ölçer. Hizmetin zamanlayıcıları gerçekten sürdürdüğü TELEFONDA ölçülür (sahip listesi).
 *
 * Kanca + süzgeç + köprü BİRLİKTE koşar; sahte olan yalnız TELEFONDUR ve Android gibi davranır:
 *  · uygulama arkadayken JavaScript zamanlayıcıları İLERLEMEZ (RN `JavaTimerManager.onHostPause`), yalnız saat ve telefonun kendi alarmı ilerler;
 *  · alarm çalınca uygulama arkadaysa haber doğrudan gösterilir, öndeyse uygulamanın işleyicisine sorulur;
 *  · izin yokken haber sessizce atılır, hata dönmez.
 * Eski testler arkadayken sahte JS saatini ilerlettiği için yeşildi; telefonda haber hiç çıkmıyordu.
 */
let mockOnPlanda = false;
jest.mock("@/hooks/useSayfaGorunur", () => ({ useSayfaGorunur: () => mockOnPlanda }));
let mockMod: string | null = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  PROFIL_BASLIGI: "X-PEMF-Profil",
  authHeaders: () => (mockMod ? { "X-PEMF-Profil": mockMod } : {}),
}));
let mockIzleniyor = true;
jest.mock("@/hooks/useSessionWatch", () => ({ useSessionWatch: () => mockIzleniyor }));
jest.mock("@/hooks/useYeniSurumBildirimi", () => ({ useYeniSurumBildirimi: () => undefined }));

import { act, renderHook } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useBaglantiBildirimi } from "@/hooks/useBaglantiBildirimi";
import { useCihazBildirimi, type CanliBildirimKaynagi } from "@/hooks/useCihazBildirimi";
import { tercihleriYaz } from "@/services/bildirimTercihleri";
import { VARSAYILAN_TERCIHLER, type CihazBildirimi } from "@/services/cihazBildirimi";
import type { ExpoBildirimModulu } from "@/services/bildirimKoprusu";
import trBildirim from "@/i18n/tr/bildirim.json";
import enBildirim from "@/i18n/en/bildirim.json";

const ID = "pemf-yerel-baglanti";
const KOPTU = trBildirim.baglanti.koptu;
const DONDU = trBildirim.baglanti.dondu;

interface Istek { identifier: string; content: { body: string; sound?: boolean; data: { kanal: string } }; trigger: { channelId: string; type?: string; seconds?: number } }
/** Telefon: ekranda duran bildirimler + bekleyen alarmlar + kullanıcının gördüğü bütün haberler. */
let telefon: {
  izin: boolean; duran: Map<string, string>; alarmlar: Map<string, { an: number; istek: Istek }>; gorulen: string[]; sessiz: string[];
  isleyici: (n: unknown) => Promise<{ shouldShowBanner: boolean; shouldShowList: boolean; shouldPlaySound: boolean }>;
  iptalBekle: Promise<void> | null;
};
const goster = (i: Istek) => {
  if (!telefon.izin) return;
  telefon.duran.set(i.identifier, i.content.body);
  telefon.gorulen.push(i.content.body);
  if (i.content.sound === false) telefon.sessiz.push(i.content.body);
};
const MOD = {
  AndroidImportance: { HIGH: 6, DEFAULT: 5, LOW: 4 },
  setNotificationHandler: (h: { handleNotification: typeof telefon.isleyici }) => { telefon.isleyici = h.handleNotification; },
  setNotificationChannelAsync: async () => null,
  scheduleNotificationAsync: async (i: Istek) => {
    if (i.trigger.type === "timeInterval") telefon.alarmlar.set(i.identifier, { an: Date.now() + i.trigger.seconds! * 1000, istek: i });
    else goster(i);
    return i.identifier;
  },
  cancelScheduledNotificationAsync: async (id: string) => {
    if (telefon.iptalBekle) await telefon.iptalBekle;
    telefon.alarmlar.delete(id);
  },
  dismissNotificationAsync: async (id: string) => { telefon.duran.delete(id); },
  getPermissionsAsync: async () => ({ granted: telefon.izin, status: telefon.izin ? "granted" : "denied", canAskAgain: true }),
} as unknown as ExpoBildirimModulu;

let bagli: boolean;
let seans: { isActive: boolean; durationSec: number; elapsedSec: number };
const canli = () => ({ snapshot: { activeTreatment: seans }, wsConnected: bagli }) as unknown as CanliBildirimKaynagi;
let h: ReturnType<typeof renderHook<void, object>>;
const bosalt = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const kur = async () => {
  h = renderHook(() => useCihazBildirimi(canli(), MOD), { initialProps: {} });
  await bosalt();
};
const ciz = async (d: { bagli?: boolean; onPlanda?: boolean } = {}) => {
  bagli = d.bagli ?? bagli;
  mockOnPlanda = d.onPlanda ?? mockOnPlanda;
  h.rerender({});
  await bosalt();
};
/** Zaman geçer: saat + telefon alarmları her zaman; JS zamanlayıcıları YALNIZ uygulama öndeyken. */
const gecsin = async (sn: number) => {
  for (let i = 0; i < sn; i++) {
    if (mockOnPlanda) await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    else jest.setSystemTime(Date.now() + 1000);
    for (const [id, a] of [...telefon.alarmlar]) {
      if (a.an > Date.now()) continue;
      telefon.alarmlar.delete(id);
      if (!mockOnPlanda || (await telefon.isleyici({ request: { content: a.istek.content } })).shouldShowBanner) goster(a.istek);
    }
  }
  await bosalt();
};

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.useFakeTimers();
  telefon = { izin: true, duran: new Map(), alarmlar: new Map(), gorulen: [], sessiz: [], isleyici: async () => { throw new Error("işleyici kurulmadı"); }, iptalBekle: null };
  mockOnPlanda = true;
  mockIzleniyor = true;
  mockMod = "veterinarian";
  bagli = true;
  seans = { isActive: true, durationSec: 1800, elapsedSec: 60 };
});
afterEach(() => {
  h?.unmount(); // kancayı kurmayan test tek başına (`-t`) koşunca da iddiasıyla geçer / kalır
  jest.useRealTimers();
});

it("KRİTİK (PLT-A1): uygulama ARKADAYKEN bağlantı kopup 30 sn dönmezse haber GELİR — JS zamanlayıcısı durmuşken, bir kez", async () => {
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await gecsin(29);
  expect(telefon.gorulen).toEqual([]);
  await gecsin(2);
  expect([...telefon.duran]).toEqual([[ID, KOPTU]]);
  await gecsin(600);
  expect(telefon.gorulen).toEqual([KOPTU]);
});

it("KRİTİK (DG-2, sıra): önce ÖNDEYKEN kopup sonra ekran kilitlenirse haber yine gelir (arkaya geçişten 30 sn sonra)", async () => {
  await kur();
  await ciz({ bagli: false });
  await gecsin(90);
  expect(telefon.gorulen).toEqual([]); // önde: ekran zaten "bağlantı yok" diyor
  await ciz({ onPlanda: false });
  await gecsin(31);
  expect(telefon.gorulen).toEqual([KOPTU]);
});

it("KRİTİK (geç gelen veri): hizmetin çalıştığı bilgisi kopmadan SONRA gelirse haber yine kurulur", async () => {
  mockIzleniyor = false; // Android hizmeti başlattı ama olayı henüz ulaşmadı (seans başlar başlamaz ekran kilitlendi)
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  expect(telefon.alarmlar.size).toBe(0);
  mockIzleniyor = true;
  await ciz();
  await gecsin(31);
  expect(telefon.gorulen).toEqual([KOPTU]);
});

it("bağlantının arkadayken 30 sn dolmadan döndüğü görülürse alarm iptal; sonraki kopma baştan sayılır", async () => {
  await kur();
  await ciz({ onPlanda: false });
  for (let i = 0; i < 2; i++) {
    await ciz({ bagli: false });
    await gecsin(20);
    await ciz({ bagli: true });
    await gecsin(20);
  }
  expect(telefon.gorulen).toEqual([]);
  expect(telefon.alarmlar.size).toBe(0);
});

it("KRİTİK: uygulama öne gelince bekleyen alarm da, ekranda duran haber de kalkar", async () => {
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await gecsin(10);
  await ciz({ onPlanda: true });
  await gecsin(60);
  expect(telefon.gorulen).toEqual([]);
  await ciz({ onPlanda: false });
  await gecsin(31);
  expect(telefon.duran.size).toBe(1);
  await ciz({ onPlanda: true });
  expect(telefon.duran.size).toBe(0);
});

it("KRİTİK (sıra): alarm uygulama öne gelirken çalarsa önde GÖSTERİLMEZ (yalnız Güvenlik önde düşer)", async () => {
  await kur();
  const kanal = (k?: string) => telefon.isleyici({ request: { content: { data: { kanal: k } } } });
  expect(await kanal("seans")).toEqual({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false });
  expect((await kanal("bilgi")).shouldShowBanner).toBe(false);
  expect(await kanal("guvenlik")).toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false });
  expect((await kanal()).shouldShowBanner).toBe(true);
  expect((await telefon.isleyici(undefined)).shouldShowBanner).toBe(true);
});

it("haber gösterildikten sonra bağlantının arkadayken döndüğü görülürse AYNI bildirim 'yeniden bağlandı'ya döner; sonra yeniden kopabilir", async () => {
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await gecsin(40);
  await ciz({ bagli: true });
  expect([...telefon.duran]).toEqual([[ID, DONDU]]);
  await ciz({ bagli: false });
  await gecsin(31);
  expect(telefon.gorulen).toEqual([KOPTU, DONDU, KOPTU]);
  expect(telefon.sessiz).toEqual([]); // KRİTİK (H4-2.1): "yeniden bağlandı"dan sonraki 75 sn içindeki ikinci kopma da çalar
});

it("KRİTİK (DG-3): seans yokken, planlanan bitişi 30 sn içindeyken ya da geçmişken kopma bildirilmez", async () => {
  const dene = async (s: Partial<typeof seans>) => {
    telefon.gorulen = [];
    seans = { ...seans, ...s };
    bagli = true;
    mockOnPlanda = true;
    await kur();
    await ciz({ onPlanda: false });
    await ciz({ bagli: false });
    await gecsin(60);
    h.unmount();
    return telefon.gorulen.length;
  };
  expect(await dene({ isActive: false })).toBe(0);
  expect(await dene({ isActive: true, elapsedSec: 1770 })).toBe(0);
  expect(await dene({ elapsedSec: 1769 })).toBe(1);
  expect(await dene({ durationSec: 0, elapsedSec: 5000 })).toBe(1); // planlanan bitiş bilinmiyor
});

it("KRİTİK (DG-3, sıra): önde kopuk beklerken planlanan bitiş geçerse arkaya alınınca haber YOK", async () => {
  seans.elapsedSec = 1700;
  await kur();
  await ciz({ bagli: false });
  await gecsin(120);
  await ciz({ onPlanda: false });
  await gecsin(60);
  expect(telefon.gorulen).toEqual([]);
});

it("KRİTİK (DG-3, geç gelen veri): kopukken HTTP yedeği 'seans bitti' derse haber YOK; kopukken gelen örnek veri seans BAŞLATMAZ", async () => {
  await kur();
  await ciz({ bagli: false });
  seans = { ...seans, isActive: false };
  await ciz();
  seans = { ...seans, isActive: true };
  await ciz({ onPlanda: false });
  await gecsin(60);
  expect(telefon.gorulen).toEqual([]);
});

it("KRİTİK (sıra): geç biten iptal, sonradan kurulan alarmı SİLMEZ", async () => {
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await gecsin(5);
  let iptalBitsin: () => void = () => undefined;
  telefon.iptalBekle = new Promise((r) => { iptalBitsin = r; });
  await ciz({ bagli: true });
  await ciz({ bagli: false });
  iptalBitsin();
  telefon.iptalBekle = null;
  await bosalt();
  await gecsin(31);
  expect(telefon.gorulen).toEqual([KOPTU]);
});

it("uygulama yeniden açılınca önceki çalışmadan kalan alarm ve haber kalkar", async () => {
  telefon.alarmlar.set(ID, { an: Date.now() + 5000, istek: { identifier: ID, content: { body: "eski", data: { kanal: "seans" } }, trigger: { channelId: "pemf-seans" } } });
  telefon.duran.set(ID, "eski");
  bagli = false;
  await kur();
  expect([telefon.alarmlar.size, telefon.duran.size]).toEqual([0, 0]);
});

it("INC-D-77 (6): izin yokken ya da Seans kanalı kapalıyken haber planlanmaz; bağlantı dönünce 'yeniden bağlandı' da gelmez", async () => {
  telefon.izin = false;
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  expect(telefon.alarmlar.size).toBe(0);
  await gecsin(40);
  telefon.izin = true;
  await ciz({ bagli: true });
  expect(telefon.gorulen).toEqual([]);
  await act(async () => { await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, seans: false }); });
  await ciz({ bagli: false });
  expect(telefon.alarmlar.size).toBe(0);
});

it("ev sahibi profilinde bağlantı haberi planlanmaz", async () => {
  mockMod = "pet_owner";
  await kur();
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await gecsin(60);
  expect(telefon.gorulen).toEqual([]);
});

it("telefon bildirimi hata verirse kanca susar, sonraki haber yine planlanır", async () => {
  const uyari = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await kur();
  telefon.iptalBekle = Promise.reject(new Error("köprü yok"));
  telefon.iptalBekle.catch(() => undefined);
  await ciz({ onPlanda: false });
  await ciz({ bagli: false });
  await ciz({ bagli: true });
  telefon.iptalBekle = null;
  await ciz({ bagli: false });
  await gecsin(31);
  expect(telefon.gorulen).toEqual([KOPTU]);
  uyari.mockRestore();
});

it("KRİTİK (hata yolu): açılıştaki kaldırma ve ilk planlama hata FIRLATIRSA sıra kilitlenmez — sonraki kopma yine planlanır", async () => {
  const uyari = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  const kaldir = jest.fn<Promise<unknown>, [string]>(async () => undefined).mockRejectedValueOnce(new Error("kaldırma düştü"));
  const gonder = jest.fn<Promise<boolean>, [CihazBildirimi, number?]>(async () => true).mockRejectedValueOnce(new Error("alarm kurulamadı"));
  const g = { acik: true, bagli: true, seansSuruyor: true, kalanSn: 1740, onPlanda: false, t: (a: string) => a, gonder, kaldir };
  h = renderHook((p: object) => useBaglantiBildirimi({ ...g, ...p }), { initialProps: {} });
  await bosalt();
  for (const bagliMi of [false, true, false]) {
    h.rerender({ bagli: bagliMi });
    await bosalt();
  }
  expect(gonder.mock.calls.map(([b, sn]) => [b.mesajlar.tr, sn])).toEqual([["bildirim.baglanti.koptu", 30], ["bildirim.baglanti.koptu", 30]]);
  expect(kaldir).toHaveBeenCalledTimes(2);
  expect(uyari.mock.calls.map(([, e]) => String(e))).toEqual(["Error: alarm kurulamadı"]); // açılış temizliğinin hatası sessiz
  uyari.mockRestore();
});

it("metin telefonun BİLEMEYECEĞİNİ söylemez ('sürüyor' değil 'son bilgiye göre sürüyordu'); durdurma cihazın başında; iki dilde", () => {
  expect(KOPTU).toContain("Son bilgiye göre seans sürüyordu; güncel durum için uygulamayı açın");
  expect(KOPTU).not.toMatch(/sürüyor[;.]|yeniden bağlanıyor/);
  expect(KOPTU).toContain("cihazın başında ACİL DURDUR'a basın");
  expect(enBildirim.baglanti.koptu).toContain("At last contact the session was still running; open the app to see its current status");
  expect(enBildirim.baglanti.koptu).not.toMatch(/continues|reconnecting/);
  expect(enBildirim.baglanti.koptu).toContain("press EMERGENCY STOP at the device");
});

describe("DA-30 / INC-D-81 (2): seans izleme hizmeti ÇALIŞMIYORSA bağlantı haberi yok", () => {
  beforeEach(() => { mockIzleniyor = false; });

  it("KRİTİK: arkada, önden arkaya geçerken ve uzun kopmada hiçbir alarm kurulmaz, haber çıkmaz", async () => {
    await kur();
    await ciz({ onPlanda: false });
    await ciz({ bagli: false });
    expect(telefon.alarmlar.size).toBe(0);
    await gecsin(90);
    await ciz({ bagli: true });
    await ciz({ bagli: false, onPlanda: true });
    await ciz({ onPlanda: false });
    expect(telefon.alarmlar.size).toBe(0);
    await gecsin(90);
    expect(telefon.gorulen).toEqual([]);
  });

  it("önceki sürümden / çalışmadan kalan alarm ve haber açılışta kalkar", async () => {
    telefon.alarmlar.set(ID, { an: Date.now() + 5000, istek: { identifier: ID, content: { body: "eski", data: { kanal: "seans" } }, trigger: { channelId: "pemf-seans" } } });
    telefon.duran.set(ID, "eski");
    await kur();
    expect([telefon.alarmlar.size, telefon.duran.size]).toEqual([0, 0]);
  });

  it("KRİTİK (sıra): hizmet alarm KURULDUKTAN sonra biterse alarm yine iptal edilir (bağlantı dönünce yanlış haber çıkmaz)", async () => {
    mockIzleniyor = true;
    await kur();
    await ciz({ onPlanda: false });
    await ciz({ bagli: false });
    expect(telefon.alarmlar.size).toBe(1);
    mockIzleniyor = false;
    await ciz({ bagli: true });
    expect(telefon.alarmlar.size).toBe(0);
  });

  it("KRİTİK: Ayarlar satırı bağlantı haberini yalnız ayar açıkken vaat eder (TR + EN)", () => {
    expect([trBildirim.ayar.seans, enBildirim.ayar.seans]).toEqual(["Seans (bitti, 2 dk kaldı, AI Pro kendiliğinden durdu, kabin sensörü)", "Session (finished, 2 min left, AI Pro stopped on its own, cabin sensor)"]);
    expect(trBildirim.ayar.seansBaglantili).toContain("telefon bağlantısı");
    expect(enBildirim.ayar.seansBaglantili).toContain("phone connection");
  });
});
