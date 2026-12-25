// Author: mertaygn, cglrgrkn
/**
 * BLD-11 (Y567, D:G6a2) — yeni sürüm hazır: uygulama arkaya geçerken, seans / bobin çalışmıyorken, günde en çok bir; yalnız haber (Y253).
 */
const mockVarMi = jest.fn();
let mockAtlanan = 0;
jest.mock("@/services/mobileUpdate", () => ({
  guncellemeVarMi: (...a: unknown[]) => mockVarMi(...a),
  atlandiMi: (v: number) => v === mockAtlanan,
}));

import { act, renderHook } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DENETIM_ARALIGI_MS, GUN_ANAHTARI, useYeniSurumBildirimi, type YeniSurumGirdisi } from "@/hooks/useYeniSurumBildirimi";
import trBildirim from "@/i18n/tr/bildirim.json";
import enBildirim from "@/i18n/en/bildirim.json";

let gonder: jest.Mock;
let simdi: number;
const girdi = (x: Partial<YeniSurumGirdisi> = {}): YeniSurumGirdisi => ({
  onPlanda: true, mesgul: false, istenir: true, t: (a, s) => `${a}|${s?.surum}`, gonder, ...x,
});
const kur = () => renderHook((p: YeniSurumGirdisi) => useYeniSurumBildirimi(p), { initialProps: girdi() });
type Kanca = ReturnType<typeof kur>;
const ciz = (h: Kanca, x: Partial<YeniSurumGirdisi>) => act(async () => { h.rerender(girdi(x)); });
/** Öne gelir, sonra `x` durumuyla arkaya geçer. */
const arkaya = async (h: Kanca, x: Partial<YeniSurumGirdisi> = {}) => {
  await ciz(h, {});
  await ciz(h, { onPlanda: false, ...x });
};

beforeEach(async () => {
  await AsyncStorage.clear();
  mockAtlanan = 0;
  mockVarMi.mockReset().mockResolvedValue({ varMi: true, surum: { version: "2.4.4", versionCode: 244 } });
  gonder = jest.fn(async () => true);
  simdi = new Date(2026, 11, 24, 9, 0, 0).getTime();
  jest.spyOn(Date, "now").mockImplementation(() => simdi);
});
afterEach(() => jest.restoreAllMocks());

it("KRİTİK: önde hiç denetlemez; arkaya geçince bir kez bildirir (kanal Bilgi) ve günü yazar", async () => {
  const h = kur();
  await act(async () => undefined);
  expect(mockVarMi).not.toHaveBeenCalled();
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(1);
  expect(gonder.mock.calls[0][0]).toEqual({
    kimlik: "yerel-surum", tur: "BLD-11", kanal: "bilgi", mesajlar: { tr: "bildirim.yeniSurum|2.4.4", en: "bildirim.yeniSurum|2.4.4" },
  });
  expect(await AsyncStorage.getItem(GUN_ANAHTARI)).toBe("2026-12-24");
});

it("KRİTİK: günde en çok bir — aynı gün yeniden açılan uygulama da susar; ertesi gün yeniden haber verir", async () => {
  await arkaya(kur());
  const h = kur(); // uygulama yeniden açıldı (bellek boş, gün kaydı duruyor)
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(1);
  simdi += 24 * 3600 * 1000;
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(2);
});

it("ağa en çok 6 saatte bir çıkar", async () => {
  mockVarMi.mockResolvedValue({ varMi: false, surum: null });
  const h = kur();
  await arkaya(h);
  simdi += DENETIM_ARALIGI_MS - 1;
  await arkaya(h);
  expect(mockVarMi).toHaveBeenCalledTimes(1);
  simdi += 1;
  await arkaya(h);
  expect(mockVarMi).toHaveBeenCalledTimes(2);
  expect(gonder).not.toHaveBeenCalled();
});

it.each([
  ["sürüm dosyası okunamadı (internetsiz cihaz ağı)", async () => ({ varMi: false, sebep: "manifest" })],
  ["denetim hata fırlattı", async () => { throw new Error("ağ yok"); }],
])("KRİTİK: %s — 6 saatlik hak HARCANMAZ, internetli ağdaki ilk arkaya geçişte bildirir (INC-D-77 (5))", async (_ad, yanit) => {
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  mockVarMi.mockImplementationOnce(yanit);
  const h = kur();
  await arkaya(h);
  expect(gonder).not.toHaveBeenCalled();
  simdi += 10 * 60 * 1000;
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(1);
});

it("KRİTİK: ağ beklenirken seans başladıysa hak harcanmaz — seans bitince sonraki arkaya geçiş bildirir", async () => {
  let bitir: (v: unknown) => void = () => undefined;
  mockVarMi.mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
  const h = kur();
  await arkaya(h);
  await ciz(h, { onPlanda: false, mesgul: true });
  await act(async () => bitir({ varMi: true, surum: { version: "2.4.4", versionCode: 244 } }));
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(1);
});

it("KRİTİK: denetim sürerken yeniden arkaya geçiş İKİNCİ isteği açmaz", async () => {
  mockVarMi.mockImplementation(() => new Promise(() => undefined));
  const h = kur();
  await arkaya(h);
  await arkaya(h);
  expect(mockVarMi).toHaveBeenCalledTimes(1);
});

it("KRİTİK: seans / bobin sürerken ya da profil istemiyorken ağa çıkmaz, bildirmez; engel kalkınca sonraki arkaya geçişte dener", async () => {
  const h = kur();
  await arkaya(h, { mesgul: true });
  await arkaya(h, { istenir: false });
  expect(mockVarMi).not.toHaveBeenCalled();
  await arkaya(h);
  expect(gonder).toHaveBeenCalledTimes(1);
});

it.each([["seans başlarsa", { mesgul: true }], ["uygulama öne gelirse", { onPlanda: true }]])(
  "KRİTİK: ağ beklenirken %s bildirim gitmez", async (_ad, x) => {
    let bitir: (v: unknown) => void = () => undefined;
    mockVarMi.mockImplementation(() => new Promise((r) => { bitir = r; }));
    const h = kur();
    await arkaya(h);
    await ciz(h, { onPlanda: false, ...x });
    await act(async () => bitir({ varMi: true, surum: { version: "2.4.4", versionCode: 244 } }));
    expect(gonder).not.toHaveBeenCalled();
  });

it("kullanıcının ertelediği sürüm ve boş sürüm bilgisi bildirilmez", async () => {
  mockAtlanan = 244;
  await arkaya(kur());
  mockAtlanan = 0;
  mockVarMi.mockResolvedValue({ varMi: true, surum: null });
  await arkaya(kur());
  expect(mockVarMi).toHaveBeenCalledTimes(2);
  expect(gonder).not.toHaveBeenCalled();
});

it("bildirim gösterilemediyse gün yazılmaz (sonra yeniden dener)", async () => {
  gonder.mockResolvedValue(false);
  await arkaya(kur());
  expect(gonder).toHaveBeenCalledTimes(1);
  expect(await AsyncStorage.getItem(GUN_ANAHTARI)).toBeNull();
});

it("ağ hatası uygulamayı düşürmez, günlüğe yazılır", async () => {
  const uyari = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  mockVarMi.mockRejectedValue(new Error("ağ yok"));
  await arkaya(kur());
  expect(uyari).toHaveBeenCalledTimes(1);
  expect(gonder).not.toHaveBeenCalled();
});

it("metin yalnız haber verir: onaysız kurulum yok (Y253), iki dilde", () => {
  expect(trBildirim.yeniSurum).toContain("siz onaylamadan kurulmaz");
  expect(enBildirim.yeniSurum).toContain("nothing is installed without your approval");
});
