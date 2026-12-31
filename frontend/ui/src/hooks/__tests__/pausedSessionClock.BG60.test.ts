// Author: mertaygn, cglrgrkn
/**
 * BG60 · Y776 — AI Pro duraklayınca seansın süresi durur; istemci saymayı SÜRDÜRMEZ. Eskiden seans kartı, telefon izlemesi, alan haritası ve
 * "Seans tamamlandı" iletisi duvar saatiyle saymaya devam ediyordu: kart duraklarken sıfıra inip süren seansı bitmiş gösterebiliyordu.
 * Alan yoksa (eski sunucu, elle seans) davranış AYNEN. GERÇEK: useSessionControl, useSessionAdoption, useSessionEndNotice, gecenSn. Sahte: ağ, canlı durum.
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(), apiGet: jest.fn(async () => ({})), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { bridgeBaseUrl: "http://device.local/api" } }));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
const mockTost = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockTost }) }));

import { act, renderHook } from "@testing-library/react-native";
import { apiGet } from "@/services/apiClient";
import { PAUSE_STEP_BACK_SEC, useSessionAdoption, type BenimsemeGirdisi } from "@/hooks/useSessionAdoption";
import { useSessionControl } from "@/hooks/useSessionControl";
import { SETTLE_MS, useSessionEndNotice } from "@/hooks/useSessionEndNotice";
import { durumIletisi, gecenSn, gelisDamgala } from "@/services/twinBridge";
import type { ActiveTreatment } from "@/types/domain";

const mockApiGet = apiGet as jest.Mock;
const ws = (ek: Partial<ActiveTreatment> = {}): ActiveTreatment => ({
  mode: "AI Pro · Fantom", frequencyHz: 40, intensityMt: 0, remainingMin: 5, elapsedSec: 0, durationSec: 300, isActive: true, ...ek,
});
const gecsin = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue({});
  mockTost.mockClear();
});
afterEach(() => jest.useRealTimers());

describe("seans kartının sayacı (useSessionControl)", () => {
  const aktif = (ek: object) => ({ is_active: true, mode: "AI Pro", duration_minutes: 5, ...ek });

  // Yanıt ağdan gecikmeyle gelir: sıfır gecikmede sayacın atışıyla aynı ana düşer ve sonuç iki zamanlayıcının sırasına kalır (sahte saat 10 → 15 bu
  // sırayı değiştirdi: yinelenen zamanlayıcı her atışta sıranın sonuna geçer).
  it.each([50, 950])("KRİTİK: açılışta duraklamış seans saymaz; bağlantı kopsa da süren seans 'bitti' olmaz; sürüş başlayınca sayar (yanıt %i ms)", async (delay) => {
    mockApiGet.mockResolvedValueOnce(aktif({ elapsed_sec: 298, remaining_sec: 2, sure_isliyor: false }));
    mockApiGet.mockResolvedValue(null); // mutabakat ulaşmıyor: eski sayaç 2 sn sonra kartı kapatırdı
    const h = renderHook(() => useSessionControl());
    await act(async () => {});
    await gecsin(10_000);
    expect([h.result.current.isActive, h.result.current.elapsedSec, h.result.current.remainingSec]).toEqual([true, 298, 2]);
    mockApiGet.mockImplementation(() => new Promise((r) => setTimeout(() => r(aktif({ elapsed_sec: 298, remaining_sec: 100, sure_isliyor: true })), delay)));
    await gecsin(2000);
    mockApiGet.mockResolvedValue(null);
    await gecsin(3000);
    expect(h.result.current.elapsedSec).toBe(301);
    h.unmount();
  });

  it("KRİTİK (geç gelen veri): sayarken duraklama haberi mutabakatla gelir → sayaç o değerde durur", async () => {
    mockApiGet.mockResolvedValueOnce(aktif({ elapsed_sec: 10, remaining_sec: 290 }));
    const h = renderHook(() => useSessionControl());
    await act(async () => {});
    mockApiGet.mockResolvedValue(aktif({ elapsed_sec: 11, remaining_sec: 289, sure_isliyor: false }));
    await gecsin(2000);
    mockApiGet.mockResolvedValue(null);
    await gecsin(7000);
    expect([h.result.current.elapsedSec, h.result.current.remainingSec]).toEqual([11, 289]);
    h.unmount();
  });

  it("canlı durumdan benimsenen duraklamış seans saymaz; alan yoksa AYNEN sayar", async () => {
    mockApiGet.mockResolvedValue(null);
    const h = renderHook(() => useSessionControl());
    await act(async () => {});
    act(() => h.result.current.benimse(ws({ elapsedSec: 40, sureIsliyor: false })));
    await gecsin(5000);
    expect(h.result.current.elapsedSec).toBe(40);
    act(() => h.result.current.benimse(ws({ elapsedSec: 40 })));
    await gecsin(5000);
    expect(h.result.current.elapsedSec).toBe(45);
    h.unmount();
  });
});

describe("gelişten bu yana geçen süre (gecenSn: telefon izlemesi, alan haritası, bitiş iletisi)", () => {
  it("KRİTİK: süre dururken eklenmez (damgalı ve damgasız); işlerken ve alan yokken AYNEN", () => {
    const olc = (ek: Partial<ActiveTreatment>, damga: boolean) => {
      const at = ws({ elapsedSec: 40, baslangicEpoch: 1000, ...ek });
      if (damga) gelisDamgala(at, 1040);
      return gecenSn(at, 1100);
    };
    expect([olc({ sureIsliyor: false }, true), olc({ sureIsliyor: false }, false)]).toEqual([40, 40]);
    expect([olc({ sureIsliyor: true }, true), olc({ sureIsliyor: true }, false)]).toEqual([100, 100]);
    expect([olc({}, true), olc({ sureIsliyor: null }, false)]).toEqual([100, 100]);
    expect(gecenSn(ws({ elapsedSec: 400.7, sureIsliyor: false }), 1100)).toBe(300); // seans süresini aşmaz
    expect(gecenSn(ws({ elapsedSec: 40.7, sureIsliyor: false }), 1100)).toBe(40);
    expect(gecenSn({ sureIsliyor: false, durationSec: 300, baslangicEpoch: 1000 }, 1100)).toBe(100); // geçen süre hiç gelmediyse başlangıçtan
    expect((durumIletisi({ activeTreatment: ws({ elapsedSec: 40, sureIsliyor: false }) }, 9999).seans as { gecenSn: number }).gecenSn).toBe(40);
  });

  it("KRİTİK: duraklarken biten seansa 'tamamlandı' denmez", async () => {
    const canli = (activeTreatment: object) => {
      const g = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment };
      mockLive = { snapshot: g, gercekSnapshot: g, wsConnected: true, haveRealData: true, tanitimAcik: false, donanimBelirsiz: false };
    };
    const at = ws({ elapsedSec: 40, sureIsliyor: false });
    gelisDamgala(at);
    canli(at);
    const h = renderHook(() => useSessionEndNotice(), { initialProps: {} });
    await gecsin(400_000);
    canli({ isActive: false });
    h.rerender({});
    await gecsin(SETTLE_MS);
    expect(mockTost.mock.calls).toEqual([["Seans durduruldu.", "success"]]);
    h.unmount();
  });
});

describe("duraklamada geçen süre biraz geri gider: yeni seans SANILMAZ (useSessionAdoption)", () => {
  const say = (once: ActiveTreatment, sonra: ActiveTreatment) => {
    const benimse = jest.fn();
    const g: BenimsemeGirdisi = { wsSeans: once, hastaAdi: "Pamuk", isActive: true, seansNesli: 1, mesgul: false, benimse };
    const h = renderHook((x: BenimsemeGirdisi) => useSessionAdoption(x), { initialProps: g });
    h.rerender({ ...g, wsSeans: sonra });
    h.unmount();
    return benimse.mock.calls.length;
  };
  it("KRİTİK: pay içindeki geri adım aynı seanstır; payı aşan ya da süre işlerken geri giden YENİ seanstır", () => {
    expect(say(ws({ elapsedSec: 40 }), ws({ elapsedSec: 40 - PAUSE_STEP_BACK_SEC, sureIsliyor: false }))).toBe(0);
    expect(say(ws({ elapsedSec: 40 }), ws({ elapsedSec: 39 - PAUSE_STEP_BACK_SEC, sureIsliyor: false }))).toBe(1);
    expect(say(ws({ elapsedSec: 40 }), ws({ elapsedSec: 39, sureIsliyor: true }))).toBe(1);
    expect(say(ws({ elapsedSec: 40 }), ws({ elapsedSec: 39 }))).toBe(1);
  });
});
