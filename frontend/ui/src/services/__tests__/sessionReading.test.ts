// Author: mertaygn, cglrgrkn
/** `/session/active` tek yerden okunur: izleyen varken 2 sn'de bir, izleyen kalmayınca durur; ekran kendisi soruyorsa ikinci istek gitmez. */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
import { READ_EVERY_MS, recordSession, screenAsksSession, sessionReading, watchSession } from "@/services/sessionReading";

const ACTIVE = { is_active: true, elapsed_sec: 100, remaining_sec: 500 };
const flush = async (ms = 0) => {
  await jest.advanceTimersByTimeAsync(ms);
};
let now = 1_800_000_000_000;
beforeEach(() => {
  now += 3_600_000; // ekranın son sorduğu an modülde kalır: her test bir saat sonra başlar
  jest.useFakeTimers({ now });
  mockGet.mockReset().mockResolvedValue(ACTIVE);
});
afterEach(() => jest.useRealTimers());

it("ilk izleyenle okur ve bildirir; ikinci izleyen yeni istek açmaz; son izleyen gidince durur ve unutur", async () => {
  const [a, b] = [jest.fn(), jest.fn()];
  recordSession(ACTIVE); // izleyen yok → saklanmaz
  expect(sessionReading()).toBeNull();
  const offA = watchSession(a);
  const offB = watchSession(b);
  await flush();
  expect(mockGet.mock.calls).toEqual([["/session/active", null, { silent: true }]]);
  expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
  expect(sessionReading()).toEqual({ elapsedSec: 100, remainingSec: 500, ticking: true, at: now / 1000 });
  offA();
  await flush(READ_EVERY_MS);
  expect(mockGet).toHaveBeenCalledTimes(2);
  offB();
  offB();
  await flush(10 * READ_EVERY_MS);
  expect(mockGet).toHaveBeenCalledTimes(2);
  expect(sessionReading()).toBeNull();
});

it("ekran aynı ucu soruyorsa istek gitmez, sormayı bırakırsa bir sonraki turda buradan okunur; bağlantı yoksa son okunan kalır; seans bitince silinir; süresizde kalan yok", async () => {
  screenAsksSession();
  const off = watchSession(jest.fn());
  await flush();
  expect(mockGet).not.toHaveBeenCalled();
  recordSession({}); // istek düştü (boş karşılık) → "seans yok" sayılmaz
  expect(sessionReading()).toBeNull();
  recordSession(ACTIVE);
  recordSession({});
  expect(sessionReading()).toMatchObject({ elapsedSec: 100 });
  await flush(READ_EVERY_MS - 500);
  screenAsksSession();
  recordSession({ ...ACTIVE, elapsed_sec: 102, sure_isliyor: false });
  await flush(500);
  expect(mockGet).not.toHaveBeenCalled();
  expect(sessionReading()).toMatchObject({ elapsedSec: 102, ticking: false });
  mockGet.mockRejectedValueOnce(new Error("ağ yok"));
  await flush(READ_EVERY_MS);
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(sessionReading()).toMatchObject({ elapsedSec: 102 });
  recordSession({ is_active: true, elapsed_sec: 5, remaining_sec: 0 });
  expect(sessionReading()).toMatchObject({ elapsedSec: 5, remainingSec: null });
  recordSession({ is_active: false });
  expect(sessionReading()).toBeNull();
  off();
});
