/**
 * KT1 (istem 89 · Y395) — `/session/start` gövde sözleşmesi: bobin başına değerler `bobin_parametreleri` (sunucu alan adları)
 * olarak gider; verilmezse gövde ESKİSİYLE AYNI (Otomatik / eski çağıranlar etkilenmez).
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
import { apiPost } from "@/services/apiClient";
import { useSessionControl, type SessionStartParams } from "@/hooks/useSessionControl";

const mockApiPost = apiPost as jest.Mock;
const TEMEL: SessionStartParams = { mode: "Manuel", frequency: 100, duty: 25, intensity: 0, phase: 0, durationMinutes: 5, coilIds: [1, 2] };

beforeEach(() => {
  jest.useFakeTimers();
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success", session: { db_session_id: 7 } });
});
afterEach(() => jest.useRealTimers());

async function baslat(p: SessionStartParams) {
  const h = renderHook(() => useSessionControl());
  await act(async () => { await Promise.resolve(); });
  await act(async () => { await h.result.current.startSession(p); });
  h.unmount();
  return mockApiPost.mock.calls.find((c) => c[0] === "/session/start")?.[1] as Record<string, unknown>;
}

it("KRITIK: bobin başına değerler sunucu alan adlarıyla TEK istekte gider", async () => {
  const govde = await baslat({
    ...TEMEL,
    bobinParametreleri: [
      { coilId: 1, frequency: 76, duty: 20, phase: 0 },
      { coilId: 2, frequency: 147, duty: 50, phase: 300 },
    ],
  });
  expect(govde.bobin_parametreleri).toEqual([
    { coil_id: 1, frequency: 76, duty: 20, phase: 0 },
    { coil_id: 2, frequency: 147, duty: 50, phase: 300 },
  ]);
  expect(mockApiPost.mock.calls.filter((c) => c[0] === "/session/start")).toHaveLength(1);
});

it("KARŞIT: verilmezse gövdede alan YOK (eski sözleşme)", async () => {
  const govde = await baslat(TEMEL);
  expect(govde).not.toHaveProperty("bobin_parametreleri");
  expect(govde).toMatchObject({ frequency: 100, duty: 25, phase: 0, coil_ids: [1, 2] });
});
