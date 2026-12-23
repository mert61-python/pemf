// Author: mertaygn, cglrgrkn
/** SHP-22 (D:G6a) — bildirim tercihleri: yerel depo, bozuk kayıt → varsayılan, dinleyiciye anında haber, hiçbir yol fırlatmaz. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { TERCIH_ANAHTARI, tercihDinle, tercihleriOku, tercihleriYaz } from "@/services/bildirimTercihleri";
import { VARSAYILAN_TERCIHLER } from "@/services/cihazBildirimi";

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
});

it("kayıt yoksa varsayılan (hepsi AÇIK); yazılan okunur; bilinmeyen / bozuk alan atılır", async () => {
  expect(await tercihleriOku()).toEqual(VARSAYILAN_TERCIHLER);
  expect(await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, seans: false })).toBe(true);
  expect(await tercihleriOku()).toEqual({ ...VARSAYILAN_TERCIHLER, seans: false });
  await AsyncStorage.setItem(TERCIH_ANAHTARI, JSON.stringify({ bilgi: false, guvenlik: "hayir", fazla: true }));
  expect(await tercihleriOku()).toEqual({ ...VARSAYILAN_TERCIHLER, bilgi: false });
  await AsyncStorage.setItem(TERCIH_ANAHTARI, "{bozuk");
  expect(await tercihleriOku()).toEqual(VARSAYILAN_TERCIHLER);
  await AsyncStorage.setItem(TERCIH_ANAHTARI, "5");
  expect(await tercihleriOku()).toEqual(VARSAYILAN_TERCIHLER);
});

it("dinleyici yazımda haber alır; hatalı dinleyici ötekileri bozmaz; bırakılınca haber almaz; depo hatası false", async () => {
  const gelen: unknown[] = [];
  const birak = tercihDinle((x) => gelen.push(x));
  const birak2 = tercihDinle(() => {
    throw new Error("x");
  });
  await tercihleriYaz({ ...VARSAYILAN_TERCIHLER, guvenlik: false });
  expect(gelen).toEqual([{ ...VARSAYILAN_TERCIHLER, guvenlik: false }]);
  birak();
  birak2();
  jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));
  expect(await tercihleriYaz(VARSAYILAN_TERCIHLER)).toBe(false);
  expect(gelen).toHaveLength(1);
  jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
  expect(await tercihleriOku()).toEqual(VARSAYILAN_TERCIHLER);
});
