// Author: mertaygn, cglrgrkn
/**
 * LE1 f (istem 68 · canlı denetim 2026-11-26 S1) — uzaktan KİMLİKLE çözümleme eşleştirme sırrını gösterir; kod yolu DEĞİŞMEZ.
 *
 * ÖLÇÜLEN: `uzakCihaziKimlikleCoz(id)` bulutu yalnız `p_device_id` ile çağırıyordu; bulut sırsız kimlikle cihazın tünel adresini
 * veriyordu (kimlik eski kurulumlarda MAC adresi — gizli değil). SÖZLEŞME: kodla eşleştirmede backend'in verdiği `eslestirmeSirri`
 * saklanır; kimlik çağrısı onu `p_sir` olarak gönderir; ESKİ bulut tanımı (iki parametre) sırlı çağrıyı reddederse ("hata") BİR KEZ
 * sırsız denenir (geçiş); sır yoksa sırsız çağrı. Kod çağrısı `{p_code}` AYNEN. Cihazın bulut sırrı istemciye hiç gelmez.
 * SAHTE (en alt kat): `@supabase/supabase-js` `createClient`, `fetch` (backend takası). GERÇEK: deviceRegistry, discovery, config.
 */
const mockRpc = jest.fn();
jest.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc: mockRpc }) }));

import AsyncStorage from "@react-native-async-storage/async-storage";

import { uzakCihaziKimlikleCoz, uzakCihaziKodlaCoz } from "@/services/deviceRegistry";
import { exchangeCodeForToken } from "@/services/discovery";
import { getStoredEslestirmeSirri, setStoredEslestirmeSirri } from "@/services/config";

const SIR = "s".repeat(43);
const satir = { device_id: "abc", name: "PEMF", tunnel_url: "https://t.example.com", local_ip: "192.168.137.1", last_seen: new Date().toISOString() };

beforeEach(async () => {
  mockRpc.mockReset();
  await AsyncStorage.clear();
});

it("KRITIK: kodla takas eşleştirme sırrını SAKLAR (yeni backend), eskisi vermezse saklanmaz", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ token: "t1", eslestirmeSirri: SIR }) }) as never;
  expect(await exchangeCodeForToken("http://192.168.137.1:8000", "K7M2Q9XA")).toBe(true);
  expect(await getStoredEslestirmeSirri()).toBe(SIR);
  await AsyncStorage.clear();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ token: "t2" }) }) as never;
  expect(await exchangeCodeForToken("http://192.168.137.1:8000", "K7M2Q9XA")).toBe(true);
  expect(await getStoredEslestirmeSirri()).toBeNull();
});

it("KRITIK: kimlik çağrısı sırrı p_sir olarak gönderir", async () => {
  await setStoredEslestirmeSirri(SIR);
  mockRpc.mockResolvedValue({ data: [satir], error: null });
  const s = await uzakCihaziKimlikleCoz("abc");
  expect(s.durum).toBe("bulundu");
  expect(mockRpc).toHaveBeenCalledTimes(1);
  expect(mockRpc).toHaveBeenCalledWith("resolve_device", { p_device_id: "abc", p_sir: SIR });
});

it("KARSIT: eski bulut tanımı sırlı çağrıyı reddederse BİR KEZ sırsız denenir (geçiş)", async () => {
  await setStoredEslestirmeSirri(SIR);
  mockRpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } }).mockResolvedValueOnce({ data: [satir], error: null });
  expect((await uzakCihaziKimlikleCoz("abc")).durum).toBe("bulundu");
  expect(mockRpc.mock.calls[1]).toEqual(["resolve_device", { p_device_id: "abc" }]);
});

it("KARSIT: sır yoksa sırsız çağrı; yeni bulut tanımı boş döner → 'yok' (kodla eşleştirmeye düşer)", async () => {
  mockRpc.mockResolvedValue({ data: [], error: null });
  expect(await uzakCihaziKimlikleCoz("abc")).toEqual({ durum: "yok" });
  expect(mockRpc).toHaveBeenCalledWith("resolve_device", { p_device_id: "abc" });
  expect(await uzakCihaziKimlikleCoz("  ")).toEqual({ durum: "yok" });
});

it("KARSIT: sırlı çağrı 'yok' derse sırsız YENİDEN denenmez (yalnız hata geçiş sayılır)", async () => {
  await setStoredEslestirmeSirri(SIR);
  mockRpc.mockResolvedValue({ data: [], error: null });
  expect(await uzakCihaziKimlikleCoz("abc")).toEqual({ durum: "yok" });
  expect(mockRpc).toHaveBeenCalledTimes(1);
});

it("KRITIK uyum: kod yolu {p_code} AYNEN (yayındaki istemcilerle aynı çağrı)", async () => {
  await setStoredEslestirmeSirri(SIR);
  mockRpc.mockResolvedValue({ data: [satir], error: null });
  await uzakCihaziKodlaCoz("K7M2Q9XA");
  expect(mockRpc).toHaveBeenCalledWith("resolve_device", { p_code: "K7M2Q9XA" });
});

it("KARSIT: depolama arızasında sır okunamaz → sırsız (çökmez)", async () => {
  const g = jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("depo"));
  const s = jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("depo"));
  await setStoredEslestirmeSirri(SIR); // yutulur
  mockRpc.mockResolvedValue({ data: [], error: null });
  expect(await uzakCihaziKimlikleCoz("abc")).toEqual({ durum: "yok" });
  expect(mockRpc).toHaveBeenCalledWith("resolve_device", { p_device_id: "abc" });
  g.mockRestore();
  s.mockRestore();
});
