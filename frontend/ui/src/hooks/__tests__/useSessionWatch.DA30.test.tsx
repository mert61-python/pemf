// Author: mertaygn, cglrgrkn
/**
 * DA-30 (BLD-12, Y771) — seans izleme hizmeti ne zaman başlar / biter. Hizmet yalnız AYAR AÇIK + SEANS SÜRÜYOR iken; Android yalnız uygulama
 * öndeyken başlatır. GERÇEK: useDeviceNotice + useSessionWatch + tercihler + izin okuma + süzgeç. Sahte: yerel hizmet, telefonun bildirim modülü.
 */
let mockOnPlanda = true;
jest.mock("@/hooks/usePageVisible", () => ({ usePageVisible: () => mockOnPlanda }));
let mockMod: string | null = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  PROFIL_BASLIGI: "X-PEMF-Profil",
  authHeaders: () => (mockMod ? { "X-PEMF-Profil": mockMod } : {}),
}));
jest.mock("@/hooks/useNewVersionNotice", () => ({ useNewVersionNotice: () => undefined }));
const mockHizmet = { var: true, kabul: true, calisiyor: false, basladi: [] as { title: string; text: string }[], dinleyen: new Set<(a: boolean) => void>() };
const mockDuyur = (a: boolean) => { mockHizmet.calisiyor = a; mockHizmet.dinleyen.forEach((f) => f(a)); };
jest.mock("../../../modules/session-watch", () => ({
  sessionWatchSupported: () => mockHizmet.var,
  onSessionWatchChange: (f: (a: boolean) => void) => { mockHizmet.dinleyen.add(f); return () => mockHizmet.dinleyen.delete(f); },
  startSessionWatch: async (m: { title: string; text: string }) => {
    mockHizmet.basladi.push(m);
    if (!mockHizmet.kabul) return false;
    if (!mockHizmet.calisiyor) mockDuyur(true);
    return true;
  },
  stopSessionWatch: () => { if (mockHizmet.calisiyor) mockDuyur(false); },
}));

import { act, renderHook } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDeviceNotice, type CanliBildirimKaynagi } from "@/hooks/useDeviceNotice";
import { END_GRACE_MS, MARGIN_SEC, UNKNOWN_REMAINING_SEC } from "@/hooks/useSessionWatch";
import { tercihleriYaz } from "@/services/noticePrefs";
import { VARSAYILAN_TERCIHLER } from "@/services/deviceNotice";
import type { ExpoBildirimModulu } from "@/services/noticeBridge";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

let izin: boolean;
let izinBekle: Promise<void> | null;
const MOD = {
  AndroidImportance: { HIGH: 6, DEFAULT: 5, LOW: 4 },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: async () => null,
  scheduleNotificationAsync: async () => "x",
  cancelScheduledNotificationAsync: async () => undefined,
  dismissNotificationAsync: async () => undefined,
  getPermissionsAsync: async () => { if (izinBekle) await izinBekle; return { granted: izin, status: izin ? "granted" : "denied" }; },
} as unknown as ExpoBildirimModulu;
let seans: { isActive: boolean; durationSec: number; elapsedSec: number; sureIsliyor?: boolean };
const canli = () => ({ snapshot: { activeTreatment: seans }, wsConnected: true }) as unknown as CanliBildirimKaynagi;
let h: ReturnType<typeof renderHook<void, object>>;
const bosalt = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const kur = async (mod: ExpoBildirimModulu | null = MOD) => { h = renderHook(() => useDeviceNotice(canli(), mod), { initialProps: {} }); await bosalt(); };
const ciz = async () => { h.rerender({}); await bosalt(); };
const seansDurumu = async (isActive: boolean) => { seans = { ...seans, isActive }; await ciz(); };
const ayar = async (arkaPlan: boolean) => { await act(async () => { await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan }); }); await bosalt(); };
const gecsin = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
  Object.assign(mockHizmet, { var: true, kabul: true, calisiyor: false, basladi: [] });
  mockHizmet.dinleyen.clear();
  mockOnPlanda = true;
  mockMod = "veterinarian";
  izin = true;
  izinBekle = null;
  seans = { isActive: true, durationSec: 1800, elapsedSec: 0 };
});
afterEach(() => { h.unmount(); jest.useRealTimers(); });

it("KRİTİK: varsayılan KAPALI — seans sürse de hizmet başlamaz; ayar açılınca (geç gelen veri) başlar, kapatılınca hemen biter", async () => {
  await kur();
  expect(mockHizmet.basladi).toEqual([]);
  await ayar(true);
  expect(mockHizmet.calisiyor).toBe(true);
  expect(mockHizmet.basladi).toEqual([{ title: "Seans izleniyor", text: expect.stringContaining("cihazın başında ACİL DURDUR'a basın"), channelName: "Seans izleme" }]);
  await ayar(false);
  expect(mockHizmet.calisiyor).toBe(false);
});

it("KRİTİK: yalnız seans sürerken — seans yokken başlamaz, sonradan başlayan seansta başlar; bitince son haber için bekler, sonra biter", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  seans.isActive = false;
  await kur();
  await gecsin(END_GRACE_MS * 2);
  expect(mockHizmet.basladi).toEqual([]);
  await seansDurumu(true);
  expect(mockHizmet.calisiyor).toBe(true);
  await seansDurumu(false);
  await gecsin(END_GRACE_MS - 1000);
  expect(mockHizmet.calisiyor).toBe(true);
  await gecsin(1000);
  expect(mockHizmet.calisiyor).toBe(false);
});

it("KRİTİK (sıra): bekleme sürerken YENİ seans başlarsa hizmet bitmez", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  await kur();
  await seansDurumu(false);
  await gecsin(END_GRACE_MS - 1000);
  await seansDurumu(true);
  await gecsin(END_GRACE_MS * 2);
  expect(mockHizmet.calisiyor).toBe(true);
  expect(mockHizmet.basladi).toHaveLength(1);
});

it("KRİTİK (2.4.5): Android ekranı yeniden kurunca eski kökün sökülmesi süren izlemeyi kesmez; son kök sökülünce biter", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  await kur();
  const old = h;
  await kur();
  const changes: boolean[] = [];
  mockHizmet.dinleyen.add((a) => changes.push(a));
  old.unmount();
  await bosalt();
  expect([mockHizmet.calisiyor, changes]).toEqual([true, []]);
  h.unmount();
  expect(mockHizmet.calisiyor).toBe(false);
});

it("uygulama arkadayken başlatmayı DENEMEZ; öne gelince başlar. Android reddederse sonraki öne gelişte yeniden dener", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  mockOnPlanda = false;
  mockHizmet.kabul = false;
  await kur();
  expect(mockHizmet.basladi).toEqual([]);
  mockOnPlanda = true;
  await ciz();
  expect([mockHizmet.basladi.length, mockHizmet.calisiyor]).toEqual([1, false]);
  mockHizmet.kabul = true;
  for (const o of [false, true]) { mockOnPlanda = o; await ciz(); }
  expect([mockHizmet.basladi.length, mockHizmet.calisiyor]).toEqual([2, true]);
  for (const o of [false, true]) { mockOnPlanda = o; await ciz(); }
  expect(mockHizmet.basladi).toHaveLength(2); // çalışırken yinelenmez
});

it("KRİTİK (sıra): izin yanıtı beklenirken seans biterse hizmet BAŞLAMAZ; izin yoksa hiç başlamaz", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  let gelsin: () => void = () => undefined;
  izinBekle = new Promise((r) => { gelsin = r; });
  await kur();
  await seansDurumu(false);
  gelsin();
  await bosalt();
  expect(mockHizmet.basladi).toEqual([]);
  izinBekle = null;
  izin = false;
  await seansDurumu(true);
  expect(mockHizmet.basladi).toEqual([]);
});

it.each([["ev sahibi", () => { mockMod = "pet_owner"; }], ["profil seçilmemiş", () => { mockMod = null; }], ["hizmet yok", () => { mockHizmet.var = false; }]] as const)(
  "%s: ayar açık olsa da hizmet başlamaz", async (_ad, d) => {
    d();
    await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
    await kur();
    expect(mockHizmet.basladi).toEqual([]);
  });

it("KRİTİK (pil): oturum kapanıp kanca sökülünce hizmet biter", async () => {
  await kur();
  await ayar(true);
  expect(mockHizmet.calisiyor).toBe(true);
  h.unmount();
  expect(mockHizmet.calisiyor).toBe(false);
});

it("bildirim gösteremeyen kurulumda (web) başlamaz", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  await kur(null);
  expect(mockHizmet.basladi).toEqual([]);
});

it.each([["bilinen bitiş", 1800, 1800 + MARGIN_SEC], ["bilinmeyen bitiş", 0, UNKNOWN_REMAINING_SEC + MARGIN_SEC]] as const)(
  "KRİTİK (pil, %s): seansın bittiği hiç öğrenilemezse planlanan bitiş + pay sonunda biter ve kendiliğinden yeniden BAŞLAMAZ; sonraki seansta başlar", async (_ad, sure, sinir) => {
    await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
    seans.durationSec = sure;
    await kur();
    await gecsin((sinir - 1) * 1000);
    expect(mockHizmet.calisiyor).toBe(true);
    await gecsin(1000);
    await ciz();
    expect([mockHizmet.calisiyor, mockHizmet.basladi.length]).toEqual([false, 1]);
    await seansDurumu(false);
    await seansDurumu(true);
    expect([mockHizmet.calisiyor, mockHizmet.basladi.length]).toEqual([true, 2]);
  });

it("KRİTİK (BG60): AI Pro uzun süre duraklayınca bitiş ileri kayar → hizmet seans sürerken bitmez; pay durup yeniden işlerken baştan sayılır", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  await kur();
  await gecsin(1000 * 1000);
  seans = { ...seans, elapsedSec: 1000, sureIsliyor: false };
  await ciz();
  await gecsin(28 * 60 * 1000);
  seans = { ...seans, sureIsliyor: true };
  await ciz();
  await gecsin((800 + MARGIN_SEC - 1) * 1000);
  expect([mockHizmet.calisiyor, mockHizmet.basladi.length]).toEqual([true, 1]);
  await gecsin(1000);
  expect(mockHizmet.calisiyor).toBe(false);
});

it("geç gelen dil: süren hizmetin bildirimi yeni dilde yeniden yazılır", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, arkaPlan: true });
  await kur();
  __bayrakTestiAyarla(true);
  const depo = { setItem: async () => undefined };
  await act(async () => { await dilSec("en", depo); });
  await bosalt();
  expect(mockHizmet.basladi.map((m) => m.title)).toEqual(["Seans izleniyor", "Watching the session"]);
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});
