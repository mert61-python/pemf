// Author: mertaygn, cglrgrkn
/**
 * DA-01 — `isActive` hiç düşmeden başka seans benimsenince: önceki no hemen düşer, mutabakat yeni seans için YENİDEN kurulur (eskiden `startTimer`
 * aralığı temizliyor, etki yeniden koşmadığı için kart bir daha kapanmazdı) ve önceki seans için uçuşta olan yanıtlar düşer.
 * SAHTE: apiClient (ağ sınırı) · toast köprüsü · config.
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(), apiGet: jest.fn(async () => ({})), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({ "X-API-Key": "test-token" })),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/config", () => ({ serviceConfig: { bridgeBaseUrl: "http://device.local/api" } }));

import { act, renderHook } from "@testing-library/react-native";
import { apiGet, apiPost } from "@/services/apiClient";
import { useSessionControl } from "@/hooks/useSessionControl";
import type { ActiveTreatment } from "@/types/domain";

const mockApiPost = apiPost as jest.Mock;
const mockApiGet = apiGet as jest.Mock;
const WS: ActiveTreatment = { mode: "AI Pro", frequencyHz: 40, intensityMt: 0, remainingMin: 10, elapsedSec: 0, durationSec: 600, isActive: true };
const ilerle = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const baslat = { mode: "Manuel" as const, frequency: 100, duty: 25, intensity: 0, durationMinutes: 3, coilIds: [1] };
/** Yanıtı elle verilen istek. */
function askida() {
  let coz!: (v: unknown) => void;
  mockApiGet.mockReturnValueOnce(new Promise((r) => { coz = r; }));
  return (v: unknown) => act(async () => coz(v));
}

beforeEach(() => {
  jest.useFakeTimers();
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue({});
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success", session: { db_session_id: 41 } });
});
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA: 41 sürerken 42 benimsendi → no hemen null, mutabakat SÜRER: 42 öğrenilir, uzakta bitince kart kapanır", async () => {
  const h = renderHook(() => useSessionControl());
  await ilerle(0);
  expect(h.result.current.seansNesli).toBe(0);
  await act(async () => { await h.result.current.startSession(baslat); });
  expect(h.result.current).toMatchObject({ dbSessionId: 41, seansNesli: 1 });
  act(() => h.result.current.benimse(WS));
  expect(h.result.current).toMatchObject({ isActive: true, dbSessionId: null, seansNesli: 2 });
  mockApiGet.mockResolvedValue({ is_active: true, elapsed_sec: 2, remaining_sec: 598, db_session_id: 42 });
  await ilerle(2_000);
  expect(h.result.current.dbSessionId).toBe(42);
  mockApiGet.mockResolvedValue({ is_active: false });
  await ilerle(2_000);
  expect(h.result.current).toMatchObject({ isActive: false, dbSessionId: 42 });
  h.unmount();
});

it.each<[string, object]>([
  ["41 'bitti' yanıtı", { is_active: false }],
  ["41 'sürüyor' yanıtı", { is_active: true, db_session_id: 41, elapsed_sec: 100, remaining_sec: 80 }],
])("KRİTİK SIRA (geç gelen veri): %s 42 benimsendikten SONRA gelir → yeni seansa dokunmaz", async (_ad, gecYanit) => {
  const h = renderHook(() => useSessionControl());
  await ilerle(0);
  await act(async () => { await h.result.current.startSession(baslat); });
  const yanitla = askida();
  await ilerle(2_000);
  act(() => h.result.current.benimse(WS));
  await yanitla(gecYanit);
  expect(h.result.current).toMatchObject({ isActive: true, dbSessionId: null, elapsedSec: 0 });
  h.unmount();
});

it("KRİTİK SIRA (geç gelen veri): AÇILIŞ okuması uçuştayken 42 benimsendi → 41'i anlatan yanıt düşer", async () => {
  const yanitla = askida();
  const h = renderHook(() => useSessionControl());
  act(() => h.result.current.benimse(WS));
  await yanitla({ is_active: true, db_session_id: 41, duration_minutes: 5, elapsed_sec: 200, mode: "Manuel" });
  expect(h.result.current).toMatchObject({ isActive: true, dbSessionId: null, elapsedSec: 0 });
  expect(h.result.current.treatment?.mode).toBe("AI Pro");
  h.unmount();
});
