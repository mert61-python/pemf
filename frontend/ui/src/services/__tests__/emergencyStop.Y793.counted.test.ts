// Author: mertaygn, cglrgrkn
/**
 * Y793 — gönderilen her ACİL DURDUR sayılır. `useStopPress` «bu dokunuş zaten durdurdu mu»yu yalnız bu sayaçtan bilir: sayılmazsa aynı dokunuş ikinci
 * kez gönderir (`hooks/__tests__/useStopPress.oneTouch.web.test.tsx`). Ölçülen yola çıkıştır, sonuç değil: yanıt beklenmeden ve ağ hiç yokken de.
 * GERÇEK: `performEmergencyStop` ve sayaç; sahte olan yalnız ağ.
 */
jest.mock("@/services/apiClient", () => ({ apiPost: (...a: unknown[]) => mockPost(...a), authHeaders: () => ({}) }));
const mockPost = jest.fn();

import { performEmergencyStop } from "@/services/emergencyStop";
import { emergencyStopsSent } from "@/services/emergencyStopCount";

const bridge = jest.fn();
beforeEach(() => {
  (global as { fetch: unknown }).fetch = bridge;
});

it.each([
  ["teyitli", async () => ({ ok: true, json: async () => ({ confirmed: true }) }), async () => ({ confirmed: true })],
  ["ağ yok", async () => { throw new Error("ağ yok"); }, async () => { throw new Error("ağ yok"); }],
  ["istek kurulamadı", () => { throw new TypeError("geçersiz adres"); }, () => { throw new TypeError("geçersiz adres"); }],
])("KRİTİK: her gönderim sayacı tam bir artırır, yanıttan önce — %s", async (_ad, fetchSonucu, postSonucu) => {
  bridge.mockReset().mockImplementation(fetchSonucu);
  mockPost.mockReset().mockImplementation(postSonucu);
  for (const kaynak of [undefined, "exit"] as const) {
    const once = emergencyStopsSent();
    const gonderim = performEmergencyStop(kaynak);
    expect(emergencyStopsSent()).toBe(once + 1); // istekler sürerken
    await gonderim;
    expect(emergencyStopsSent()).toBe(once + 1);
  }
  expect(bridge).toHaveBeenCalledTimes(2);
});
