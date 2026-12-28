/**
 * INC-B-46 (2) (Y728) — BENİMSENEN seansın kimliği. `dbSessionId` seans bitince de korunur (gözlem notu bitişten sonra yazılır, D1.66); başka
 * istemcide başlayan seans benimsenince ÖNCEKİ seansın kimliği kalıyordu → mutabakata dek (2 sn) B, A'nın kimliğiyle görünüyor: B bu arada biterse
 * notu A'nın satırına yazılır, bitmezse kimlik "A → B değişti" sayılıp B'nin KENDİ adı silinirdi. KURAL: benimsenen seansın kimliği mutabakata
 * dek BİLİNMİYOR (null). SAHTE: apiClient (ağ sınırı) · toast köprüsü · config.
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

beforeEach(() => {
  jest.useFakeTimers();
  mockApiGet.mockReset();
  mockApiGet.mockResolvedValue({});
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success", session: { db_session_id: 5 } });
});
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA: A (5) bitti → B benimsendi: kimlik mutabakata dek BİLİNMİYOR, mutabakatla 6; biten B'nin kimliği not için korunur", async () => {
  const h = renderHook(() => useSessionControl());
  await act(async () => {});
  await act(async () => { await h.result.current.startSession({ mode: "Manuel", frequency: 100, duty: 25, intensity: 0, durationMinutes: 3, coilIds: [1] }); });
  expect(h.result.current.dbSessionId).toBe(5);
  await act(async () => { await h.result.current.stopSession(); });
  expect(h.result.current.dbSessionId).toBe(5); // D1.66: A'nın notu A'nın satırına
  act(() => h.result.current.benimse(WS));
  expect(h.result.current.isActive).toBe(true);
  expect(h.result.current.dbSessionId).toBeNull();
  mockApiGet.mockResolvedValue({ is_active: true, elapsed_sec: 2, remaining_sec: 598, db_session_id: 6 });
  await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
  expect(h.result.current.dbSessionId).toBe(6);
  mockApiGet.mockResolvedValue({ is_active: false });
  await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
  expect(h.result.current.isActive).toBe(false);
  expect(h.result.current.dbSessionId).toBe(6);
  h.unmount();
});
