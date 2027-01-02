// Author: mertaygn, cglrgrkn
/**
 * Çıkış, bilgisayara ulaşılamıyorken 16–18 sn bekliyordu (2.4.6, gerçek telefon). `onaySonrasiEngel`:
 *  - ulaşılamadığı zaten biliniyorsa sormaz; bilinmiyorsa TEK deneme, en çok 3 sn;
 *  - bilgisayar yanıt veriyorsa onay penceresi açıkken başlayan seans çıkışı yine iptal eder; yanıt gecikirse canlı bağlantının getirdiği duruma bakılır;
 *  - ulaşılamıyorsa çıkış sürer (null).
 */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/services/supabaseAuth", () => ({ supabaseAuth: { auth: {} }, oturumDeposu: {} }));

import { onaySirasindaSeansBasladi, onaySonrasiEngel } from "@/services/accountHop";
import { setLiveStateReader, type LiveState } from "@/services/liveState";

const BOSTA = { coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const SEANSTA = { coils: [{ id: 1, running: true }], activeTreatment: { isActive: true } };
let birak: (() => void) | undefined;
const canli = (s: Partial<Omit<LiveState, "snapshot">> & { snapshot: unknown }) => {
  birak = setLiveStateReader(() => ({ connected: false, unreachable: false, ...s }) as LiveState);
};

beforeEach(() => mockGet.mockReset().mockResolvedValue(null));
afterEach(() => birak?.());

it("ulaşılamadığı biliniyorsa sorulmaz, çıkış hemen sürer", async () => {
  canli({ unreachable: true, snapshot: BOSTA });
  await expect(onaySonrasiEngel()).resolves.toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
});

it.each([["sağlayıcı yok", null], ["bağlantı belirsiz", { snapshot: BOSTA }]] as const)("bilinmiyorsa (%s) tek deneme, en çok 3 sn", async (_ad, s) => {
  if (s) canli(s);
  await expect(onaySonrasiEngel()).resolves.toBeNull();
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(mockGet.mock.calls[0]).toEqual(["/dashboard-snapshot", null, { silent: true, timeoutMs: 3000, singleAttempt: true }]);
});

it("KRİTİK: bilgisayar yanıt veriyorsa pencere açıkken başlayan seans çıkışı iptal eder; boştaysa çıkılır", async () => {
  canli({ connected: true, snapshot: BOSTA });
  mockGet.mockResolvedValue(SEANSTA);
  await expect(onaySonrasiEngel()).resolves.toBe(onaySirasindaSeansBasladi());
  mockGet.mockResolvedValue(BOSTA);
  await expect(onaySonrasiEngel()).resolves.toBeNull();
});

it("KRİTİK: yanıt 3 sn'de gelmezse canlı bağlantının getirdiği seans da çıkışı iptal eder", async () => {
  canli({ connected: true, snapshot: SEANSTA });
  await expect(onaySonrasiEngel()).resolves.toBe(onaySirasindaSeansBasladi());
  mockGet.mockRejectedValue(new Error("ağ"));
  await expect(onaySonrasiEngel()).resolves.toBe(onaySirasindaSeansBasladi());
});

it("canlı bağlantı da kapalıysa eski görüntü çıkışı kilitlemez", async () => {
  canli({ connected: false, snapshot: SEANSTA });
  await expect(onaySonrasiEngel()).resolves.toBeNull();
});
