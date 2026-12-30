// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — `useDeviceNotice`: WS `cihaz_bildirimi` dinleyicisi → karar → yerel bildirim. Kanallar bir kez kurulur; profil /
 * ön plan / tercih / hasta adı kararın GÜNCEL değerleriyle (dinleyici yeniden kurulmadan); modül ya da dinleyici yoksa no-op.
 */
let mockDinle: ((b: unknown) => void) | null = null;
let mockDinleVar = true;
const mockBirak = jest.fn();
let mockHasta: { name: string; owner: string } | null = { name: "Pamuk", owner: "Ayşe" };
/** Bağlamın geri kalanı (tanıtım kipi gerçek görüntüsü · bağlantı · seans); testler değiştirir. */
let mockCanli: Record<string, unknown> = {};
const mockDinleyiciKur = (fn: (b: unknown) => void) => {
  mockDinle = fn;
  return mockBirak;
};
/** `LiveDataProvider`in kancaya verdiği canlı veri (INC-D-76: bağlamdan değil argümandan). */
const canli = () =>
  ({
    snapshot: { patient: mockHasta },
    wsConnected: true,
    ...mockCanli,
    cihazBildirimiDinle: mockDinleVar ? mockDinleyiciKur : undefined,
  }) as unknown as CanliBildirimKaynagi;
/** Telefonun cihaza bildirdiği etkin profil (`X-PEMF-Profil`); seçilmemişse başlık yok. */
let mockMod: string | null = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  PROFIL_BASLIGI: "X-PEMF-Profil",
  authHeaders: () => (mockMod ? { "X-PEMF-Profil": mockMod } : {}),
}));
let mockOnPlanda = false;
jest.mock("@/hooks/usePageVisible", () => ({ usePageVisible: () => mockOnPlanda }));
const mockGoster = jest.fn(async (..._a: unknown[]) => true);
const mockKur = jest.fn(async (..._a: unknown[]) => true);
const mockKaldir = jest.fn(async (..._a: unknown[]) => true);
let mockBaglanti: BaglantiBildirimiGirdisi;
jest.mock("@/hooks/useConnectionNotice", () => ({ useConnectionNotice: (g: BaglantiBildirimiGirdisi) => { mockBaglanti = g; } }));
let mockSurum: YeniSurumGirdisi;
jest.mock("@/hooks/useNewVersionNotice", () => ({ useNewVersionNotice: (g: YeniSurumGirdisi) => { mockSurum = g; } }));
jest.mock("@/services/noticeBridge", () => ({
  bildirimKaldir: (...a: unknown[]) => mockKaldir(...a),
  expoBildirimModulu: () => null,
  kanallariKur: (...a: unknown[]) => mockKur(...a),
  bildirimGoster: (...a: unknown[]) => mockGoster(...a),
}));

import { act, renderHook } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDeviceNotice, type CanliBildirimKaynagi } from "@/hooks/useDeviceNotice";
import { tercihleriYaz } from "@/services/noticePrefs";
import { VARSAYILAN_TERCIHLER } from "@/services/deviceNotice";
import type { BaglantiBildirimiGirdisi } from "@/hooks/useConnectionNotice";
import type { YeniSurumGirdisi } from "@/hooks/useNewVersionNotice";
import { gelisDamgala } from "@/services/twinBridge";
import type { ExpoBildirimModulu } from "@/services/noticeBridge";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const MOD = {} as ExpoBildirimModulu;
const ileti = (x: Record<string, unknown> = {}) => ({
  kimlik: "k-1",
  tur: "BLD-1",
  kanal: "guvenlik",
  mesajlar: { tr: "Pamuk için STOP DOĞRULANAMADI", en: "x" },
  tekrar: 1,
  ...x,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  mockDinle = null;
  mockDinleVar = true;
  mockMod = "veterinarian";
  mockOnPlanda = false;
  mockHasta = { name: "Pamuk", owner: "Ayşe" };
  mockCanli = {};
  mockKaldir.mockClear();
  mockGoster.mockClear();
  mockKur.mockClear();
  mockBirak.mockClear();
});

it("KRİTİK: dinleyici iletiyi karar → yerel bildirime çevirir; hasta adı gövdede YOK; kanallar kurulur", async () => {
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  expect(mockKur).toHaveBeenCalledTimes(1);
  act(() => mockDinle?.(ileti()));
  expect(mockGoster).toHaveBeenCalledTimes(1);
  const [karar, mod] = mockGoster.mock.calls[0] as unknown as [{ govde: string; identifier: string }, unknown];
  expect(karar.identifier).toBe("pemf-k-1");
  expect(karar.govde).not.toContain("Pamuk");
  expect(mod).toBe(MOD);
  h.unmount();
  expect(mockBirak).toHaveBeenCalled();
});

it("KRİTİK (BLD-K): ev sahibi profilinde güvenlik bildirimi GİTMEZ; değişen profil dinleyici yeniden kurulmadan uygulanır", async () => {
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  // Profil değişimi kancayı yeniden ÇİZDİRMEZ (sağlayıcı profilin dışında) → her haberde o anki profil okunur.
  mockMod = "pet_owner";
  act(() => mockDinle?.(ileti()));
  mockMod = null;
  act(() => mockDinle?.(ileti()));
  expect(mockGoster).not.toHaveBeenCalled();
  mockHasta = null;
  mockMod = "researcher";
  mockOnPlanda = true;
  h.rerender({});
  act(() => mockDinle?.(ileti({ kanal: "seans", tur: "SEANS-BITTI" })));
  expect(mockGoster).not.toHaveBeenCalled(); // önde: yalnız güvenlik
  act(() => mockDinle?.(ileti()));
  expect(mockGoster).toHaveBeenCalledTimes(1);
});

it("INC-D-53 (PLT-4): kayıtlı dil GEÇ gelir / Ayarlar'dan değişirse kanal adları yeni dilde yeniden kurulur", async () => {
  const depo = { setItem: async () => undefined };
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  const ad = (i: number) => (mockKur.mock.calls[i][0] as (k: string) => string)("bildirim.kanal.guvenlik");
  expect(ad(0)).toBe("Güvenlik");
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  expect(mockKur).toHaveBeenCalledTimes(2);
  expect(ad(1)).toBe("Safety");
  h.rerender({});
  expect(mockKur).toHaveBeenCalledTimes(2); // dil aynıyken yeniden kurulmaz
  h.unmount();
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

it("tercih: kayıtlı ve sonradan değişen tercih uygulanır", async () => {
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, guvenlik: false });
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  act(() => mockDinle?.(ileti()));
  expect(mockGoster).not.toHaveBeenCalled();
  await act(async () => {
    await tercihleriYaz({ ...VARSAYILAN_TERCIHLER });
  });
  act(() => mockDinle?.(ileti()));
  expect(mockGoster).toHaveBeenCalledTimes(1);
  h.unmount();
});

it("modül yoksa (web / iOS) hiçbir şey kurmaz; dinleyici yoksa kanal kurar ama dinlemez", async () => {
  const h = renderHook(() => useDeviceNotice(canli(), null));
  await act(async () => undefined);
  expect(mockKur).not.toHaveBeenCalled();
  expect(mockDinle).toBeNull();
  h.unmount();
  mockDinleVar = false;
  const h2 = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  expect(mockKur).toHaveBeenCalledTimes(1);
  expect(mockDinle).toBeNull();
  h2.unmount();
  const h3 = renderHook(() => useDeviceNotice(canli()));
  await act(async () => undefined);
  expect(mockKur).toHaveBeenCalledTimes(1); // varsayılan modül null → kurulmaz
  h3.unmount();
});

it("söküldükten sonra gelen tercih okuması durum yazmaz (canlı bayrağı)", async () => {
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  h.unmount();
  await act(async () => undefined);
  expect(mockGoster).not.toHaveBeenCalled();
});

it("KRİTİK (INC-D-56): tanıtım kipinde görüntü örnektir — gizlenen ad GERÇEK kartın hastasıdır", async () => {
  mockHasta = { name: "Örnek", owner: "Örnek Sahip" };
  mockCanli = { gercekSnapshot: { patient: { name: "Pamuk", owner: "Ayşe" } } };
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  act(() => mockDinle?.(ileti()));
  expect((mockGoster.mock.calls[0][0] as { govde: string }).govde).toBe("— için STOP DOĞRULANAMADI");
  h.unmount();
});

it("KRİTİK (2.4.5): seansın hastası seçili hastadan başkaysa onun adı da gizlenir — bitiş bildirimi seans kapandıktan sonra gelse de", async () => {
  mockCanli = { snapshot: { patient: { name: "Boncuk", owner: "Ayşe" }, activeTreatment: { isActive: true, hastaAdi: "Pamuk" } } };
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  const body = (call: number) => (mockGoster.mock.calls[call][0] as { govde: string }).govde;
  act(() => mockDinle?.(ileti()));
  expect(body(0)).toBe("— için STOP DOĞRULANAMADI");
  mockCanli = { snapshot: { patient: { name: "Boncuk", owner: "Ayşe" }, activeTreatment: { isActive: false, hastaAdi: null } } };
  h.rerender({});
  act(() => mockDinle?.(ileti({ kimlik: "k-2" })));
  expect(body(1)).toBe("— için STOP DOĞRULANAMADI");
  h.unmount();
});

const yerel = (x: Record<string, unknown> = {}) =>
  ({ kimlik: "yerel-baglanti", tur: "BLD-9", kanal: "seans", mesajlar: { tr: "koptu", en: "koptu" }, ...x }) as never;

it("KRİTİK (BLD-9): bağlantı + GERÇEK seans durumu kancaya gider; telefonun kendi bildirimi aynı süzgeçten geçer", async () => {
  mockCanli = { wsConnected: false, snapshot: { activeTreatment: { isActive: false } }, gercekSnapshot: { activeTreatment: { isActive: true } } };
  const h = renderHook(() => useDeviceNotice(canli(), MOD));
  await act(async () => undefined);
  expect([mockBaglanti.bagli, mockBaglanti.seansSuruyor, mockBaglanti.onPlanda]).toEqual([false, true, false]);
  await expect(mockBaglanti.gonder(yerel())).resolves.toBe(true);
  expect(mockGoster).toHaveBeenLastCalledWith(expect.objectContaining({ identifier: "pemf-yerel-baglanti", kanalId: "pemf-seans", govde: "koptu" }), MOD, undefined);
  mockMod = "pet_owner";
  h.rerender({});
  await expect(mockBaglanti.gonder(yerel())).resolves.toBe(false);
  expect(mockGoster).toHaveBeenCalledTimes(1);
  await expect(mockBaglanti.gonder(yerel(), 30)).resolves.toBe(false); // ev sahibi: gecikmeli de gitmez
  await mockBaglanti.kaldir("yerel-baglanti");
  expect(mockKaldir).toHaveBeenCalledWith("yerel-baglanti", MOD);
  h.unmount();
});

it("KRİTİK (BLD-9): planlanan bitişe kalan süre kancaya gider; seans yoksa ya da süre bilinmiyorsa null", async () => {
  const kalan = async (activeTreatment: Record<string, unknown> | undefined) => {
    mockCanli = { gercekSnapshot: { activeTreatment } };
    const h = renderHook(() => useDeviceNotice(canli(), MOD));
    await act(async () => undefined);
    h.unmount();
    return mockBaglanti.kalanSn;
  };
  expect(await kalan({ isActive: true, durationSec: 600, elapsedSec: 45 })).toBe(555);
  expect(await kalan({ isActive: true, durationSec: 600 })).toBe(600);
  // DA-27 (INC-D-82 GUV-2): sensörsüz seansta sunucunun `elapsedSec`i donar → gelişten bu yana geçen süre düşülür; bitiş ileri kaymaz.
  const donmus = { isActive: true, durationSec: 1200, elapsedSec: 0 };
  gelisDamgala(donmus, Date.now() / 1000 - 1190);
  expect(await kalan(donmus)).toBe(10);
  gelisDamgala(donmus, Date.now() / 1000 - 5000);
  expect(await kalan(donmus)).toBe(0);
  expect(await kalan({ isActive: true, durationSec: 0, elapsedSec: 45 })).toBeNull();
  expect(await kalan({ isActive: false, durationSec: 600, elapsedSec: 45 })).toBeNull();
  expect(await kalan(undefined)).toBeNull();
});

it("KRİTİK (BLD-11): seans, çalışan bobin ya da bilinmeyen kart durumu 'meşgul'dür; boştayken değil", async () => {
  const mesgul = async (veri: Record<string, unknown>) => {
    mockCanli = veri;
    const h = renderHook(() => useDeviceNotice(canli(), MOD));
    await act(async () => undefined);
    h.unmount();
    return mockSurum.mesgul;
  };
  expect(await mesgul({ gercekSnapshot: { activeTreatment: { isActive: true } } })).toBe(true);
  expect(await mesgul({ gercekSnapshot: { coils: [{ running: false }, { running: true }] } })).toBe(true);
  expect(await mesgul({ donanimBelirsiz: true })).toBe(true);
  expect(await mesgul({ gercekSnapshot: { activeTreatment: { isActive: false }, coils: [{ running: false }] } })).toBe(false);
});

it("BLD-11: Bilgi tercihi kapalıysa, ev sahibinde ve bildirim gösterilemeyen kurulumda sürüm denetimi istenmez", async () => {
  const h = renderHook((p: { m: ExpoBildirimModulu | null }) => useDeviceNotice(canli(), p.m), { initialProps: { m: MOD as ExpoBildirimModulu | null } });
  await act(async () => undefined);
  expect(mockSurum.istenir).toBe(true);
  h.rerender({ m: null });
  expect(mockSurum.istenir).toBe(false);
  await expect(mockSurum.gonder(yerel())).resolves.toBe(false);
  mockMod = "pet_owner";
  h.rerender({ m: MOD });
  expect(mockSurum.istenir).toBe(false);
  mockMod = "researcher";
  await act(async () => { await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, bilgi: false }); });
  h.rerender({ m: MOD });
  expect(mockSurum.istenir).toBe(false);
  h.unmount();
});
