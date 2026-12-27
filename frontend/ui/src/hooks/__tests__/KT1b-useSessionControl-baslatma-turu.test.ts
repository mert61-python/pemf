/**
 * KT1b (istem 89 · Y402) — `/session/start` gövdesi başlatma türünü (`baslatma_turu`) ve bobin başına SÜREYİ (`duration_minutes`)
 * taşır; seans kartının türü yerel başlatmada istekten, yeniden açılışta ve benimsenen seansta `/session/active`ten gelir.
 * SAHTE: apiClient (ağ sınırı) · toast köprüsü · config.
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(),
  apiGet: jest.fn(async () => ({})),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({ "X-API-Key": "test-token" })),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { bridgeBaseUrl: "http://device.local/api" } }));

import { renderHook, act } from "@testing-library/react-native";
import { apiGet, apiPost } from "@/services/apiClient";
import { hedefIsle, turuIsle, useSessionControl, type SessionStartParams } from "@/hooks/useSessionControl";
import { baslatmaTuruOku, type ActiveTreatment } from "@/types/domain";

const mockApiPost = apiPost as jest.Mock;
const mockApiGet = apiGet as jest.Mock;
const TEMEL: SessionStartParams = { mode: "Manuel", frequency: 100, duty: 25, intensity: 0, phase: 0, durationMinutes: 3, coilIds: [1, 2, 3] };

beforeEach(() => {
  jest.useFakeTimers();
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success", session: { db_session_id: 7 } });
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue({});
});
afterEach(() => jest.useRealTimers());

const govde = () => mockApiPost.mock.calls.find((c) => c[0] === "/session/start")?.[1] as Record<string, unknown>;

it("KRITIK: bobin başına süre + başlatma türü sunucu alan adlarıyla TEK istekte; seans kartı türü istekten", async () => {
  const h = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  await act(async () => {
    await h.result.current.startSession({
      ...TEMEL,
      baslatmaTuru: "bobin",
      bobinParametreleri: [
        { coilId: 1, frequency: 76, duty: 20, phase: 0, durationMinutes: 1 },
        { coilId: 2, frequency: 107, duty: 30, phase: 90, durationMinutes: 2 },
        { coilId: 3, frequency: 147, duty: 50, phase: 300, durationMinutes: 3 },
      ],
    });
  });
  expect(govde()).toMatchObject({
    baslatma_turu: "bobin",
    duration_minutes: 3,
    bobin_parametreleri: [
      { coil_id: 1, frequency: 76, duty: 20, phase: 0, duration_minutes: 1 },
      { coil_id: 2, frequency: 107, duty: 30, phase: 90, duration_minutes: 2 },
      { coil_id: 3, frequency: 147, duty: 50, phase: 300, duration_minutes: 3 },
    ],
  });
  expect(h.result.current.treatment?.baslatmaTuru).toBe("bobin");
  h.unmount();
});

it("KARŞIT: tür / süre verilmezse gövdede alan YOK (Otomatik ve KT1 gövdesi değişmez); kart türü null", async () => {
  const h = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  await act(async () => {
    await h.result.current.startSession({ ...TEMEL, bobinParametreleri: [{ coilId: 1, frequency: 76, duty: 20, phase: 0 }] });
  });
  expect(govde()).not.toHaveProperty("baslatma_turu");
  expect((govde().bobin_parametreleri as object[])[0]).toEqual({ coil_id: 1, frequency: 76, duty: 20, phase: 0 });
  expect(h.result.current.treatment?.baslatmaTuru).toBeNull();
  h.unmount();
});

it("yeniden açılışta seansın türü /session/active'ten okunur (tanınmayan değer → null)", async () => {
  mockApiGet.mockResolvedValue({ is_active: true, duration_minutes: 3, elapsed_sec: 10, baslatma_turu: "toplu" });
  const h = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  expect(h.result.current.treatment?.baslatmaTuru).toBe("toplu");
  h.unmount();
  mockApiGet.mockResolvedValue({ is_active: true, duration_minutes: 3, elapsed_sec: 10, baslatma_turu: "uydurma" });
  const h2 = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  expect(h2.result.current.treatment?.baslatmaTuru).toBeNull();
  h2.unmount();
});

it("benimsenen (WS) seansın türü mutabakatta öğrenilir; tür yoksa kart değişmez", async () => {
  mockApiGet.mockResolvedValue(null);
  const h = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  const ws: ActiveTreatment = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 3, elapsedSec: 0, durationSec: 180, isActive: true };
  act(() => { h.result.current.benimse(ws); });
  expect(h.result.current.treatment?.baslatmaTuru).toBeUndefined();
  mockApiGet.mockResolvedValue({ is_active: true, elapsed_sec: 5, remaining_sec: 175, duration_minutes: 3 });
  await act(async () => { jest.advanceTimersByTime(2000); await Promise.resolve(); await Promise.resolve(); });
  expect(h.result.current.treatment?.baslatmaTuru).toBeUndefined();
  mockApiGet.mockResolvedValue({ is_active: true, elapsed_sec: 7, remaining_sec: 173, duration_minutes: 3, baslatma_turu: "bobin" });
  await act(async () => { jest.advanceTimersByTime(2000); await Promise.resolve(); await Promise.resolve(); });
  expect(h.result.current.treatment?.baslatmaTuru).toBe("bobin");
  h.unmount();
});

it("turuIsle: seans yoksa null kalır · aynı türse AYNI nesne (gereksiz çizim yok) · farklıysa yeni nesne", () => {
  const t: ActiveTreatment = { mode: "Manuel", frequencyHz: 1, intensityMt: 0, remainingMin: 1, elapsedSec: 0, durationSec: 60, isActive: true, baslatmaTuru: "toplu" };
  expect(turuIsle(null, "bobin")).toBeNull();
  expect(turuIsle(t, "toplu")).toBe(t);
  expect(turuIsle(t, "bobin")).toEqual({ ...t, baslatmaTuru: "bobin" });
});

it("baslatmaTuruOku yalnız 'toplu' / 'bobin' kabul eder", () => {
  expect(baslatmaTuruOku("toplu")).toBe("toplu");
  expect(baslatmaTuruOku("bobin")).toBe("bobin");
  expect(baslatmaTuruOku("")).toBeNull();
  expect(baslatmaTuruOku(undefined)).toBeNull();
  expect(baslatmaTuruOku(3)).toBeNull();
});

describe("BG20 — seansın hedefi (Hazır ayar) kartta bilinir", () => {
  it("KRİTİK: hazır ayarla başlatılan seansın hedefi yerelde hemen; hedefsiz (elle) seansta null", async () => {
    const h = renderHook(() => useSessionControl());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await h.result.current.startSession({ ...TEMEL, mode: "Otomatik", targetCondition: "Doku İyileşmesi" }); });
    expect(h.result.current.treatment?.hedef).toBe("Doku İyileşmesi");
    await act(async () => { await h.result.current.startSession(TEMEL); });
    expect(h.result.current.treatment?.hedef).toBeNull();
    h.unmount();
  });

  it("yeniden açılışta /session/active'ten okunur; boş / eksik alan → null", async () => {
    mockApiGet.mockResolvedValue({ is_active: true, duration_minutes: 3, elapsed_sec: 10, target_condition: "Eklem Ağrısı" });
    const h = renderHook(() => useSessionControl());
    await act(async () => { await Promise.resolve(); });
    expect(h.result.current.treatment?.hedef).toBe("Eklem Ağrısı");
    h.unmount();
    for (const target_condition of ["", undefined]) {
      mockApiGet.mockResolvedValue({ is_active: true, duration_minutes: 3, elapsed_sec: 10, target_condition });
      const h2 = renderHook(() => useSessionControl());
      await act(async () => { await Promise.resolve(); });
      expect(h2.result.current.treatment?.hedef).toBeNull();
      h2.unmount();
    }
  });

  it("KRİTİK SIRA (geç gelen veri): başka ekranda başlayan seans önce hedefsiz benimsenir, hedef mutabakatta gelir; seans bitince yazılmaz", async () => {
    mockApiGet.mockResolvedValue(null);
    const h = renderHook(() => useSessionControl());
    await act(async () => { await Promise.resolve(); });
    act(() => { h.result.current.benimse({ mode: "Otomatik", frequencyHz: 15, intensityMt: 0, remainingMin: 3, elapsedSec: 0, durationSec: 180, isActive: true }); });
    expect(h.result.current.treatment?.hedef).toBeUndefined();
    mockApiGet.mockResolvedValue({ is_active: true, elapsed_sec: 5, remaining_sec: 175, duration_minutes: 3, target_condition: "Kas Spazmı" });
    await act(async () => { jest.advanceTimersByTime(2000); await Promise.resolve(); await Promise.resolve(); });
    expect(h.result.current.treatment?.hedef).toBe("Kas Spazmı");
    mockApiGet.mockResolvedValue({ is_active: false, target_condition: "Eklem Ağrısı" });
    await act(async () => { jest.advanceTimersByTime(2000); await Promise.resolve(); await Promise.resolve(); });
    expect(h.result.current.treatment).toMatchObject({ isActive: false, hedef: "Kas Spazmı" });
    h.unmount();
  });

  it("hedefIsle: seans yoksa null · aynıysa AYNI nesne · farklıysa yeni nesne", () => {
    const t: ActiveTreatment = { mode: "Otomatik", frequencyHz: 1, intensityMt: 0, remainingMin: 1, elapsedSec: 0, durationSec: 60, isActive: true, hedef: "A" };
    expect(hedefIsle(null, "A")).toBeNull();
    expect(hedefIsle(t, "A")).toBe(t);
    expect(hedefIsle(t, "B")).toEqual({ ...t, hedef: "B" });
  });
});
