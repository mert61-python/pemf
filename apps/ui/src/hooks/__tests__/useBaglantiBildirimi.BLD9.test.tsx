// Author: mertaygn, cglrgrkn
/**
 * BLD-9 (Y567, D:G6a2) — seans sürerken telefon cihazla bağlantısını kaybetti / geri kazandı: 30 sn eşik, sel yok, dönünce eski haber kalmaz.
 */
import { act, renderHook } from "@testing-library/react-native";
import { BAGLANTI_KIMLIGI, KOPMA_ESIGI_MS, UYKU_PAYI_MS, useBaglantiBildirimi, type BaglantiBildirimiGirdisi } from "@/hooks/useBaglantiBildirimi";
import trBildirim from "@/i18n/tr/bildirim.json";
import enBildirim from "@/i18n/en/bildirim.json";

let gonder: jest.Mock;
let kaldir: jest.Mock;
const girdi = (x: Partial<BaglantiBildirimiGirdisi> = {}): BaglantiBildirimiGirdisi => ({
  bagli: true, seansSuruyor: true, onPlanda: false, t: (a) => a, gonder, kaldir, ...x,
});
const kur = (x: Partial<BaglantiBildirimiGirdisi> = {}) =>
  renderHook((p: BaglantiBildirimiGirdisi) => useBaglantiBildirimi(p), { initialProps: girdi(x) });
const ilerle = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const gidenler = () => gonder.mock.calls.map(([b]) => b.mesajlar.tr);

beforeEach(() => {
  jest.useFakeTimers();
  gonder = jest.fn(async () => true);
  kaldir = jest.fn();
});
afterEach(() => jest.useRealTimers());

it("KRİTİK: seans sürerken 30 sn dönmeyen kopma BİR KEZ bildirilir (kanal Seans, sabit kimlik); 30 sn'den önce susar", async () => {
  expect(KOPMA_ESIGI_MS).toBe(30_000);
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS - 1);
  expect(gonder).not.toHaveBeenCalled();
  await ilerle(1);
  expect(gonder).toHaveBeenCalledTimes(1);
  expect(gonder.mock.calls[0][0]).toEqual({
    kimlik: BAGLANTI_KIMLIGI, tur: "BLD-9", kanal: "seans",
    mesajlar: { tr: "bildirim.baglanti.koptu", en: "bildirim.baglanti.koptu" },
  });
  h.rerender(girdi({ bagli: false, onPlanda: true }));
  await ilerle(10 * KOPMA_ESIGI_MS);
  expect(gonder).toHaveBeenCalledTimes(1);
});

it("KRİTİK: kısa kopma sessiz — 30 sn dolmadan dönerse ne koptu ne döndü; sonraki kopma baştan sayılır", async () => {
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(20_000);
  h.rerender(girdi());
  await ilerle(20_000);
  h.rerender(girdi({ bagli: false }));
  await ilerle(20_000);
  expect(gonder).not.toHaveBeenCalled();
  expect(kaldir).not.toHaveBeenCalled();
});

it("KRİTİK: seans yokken kopma bildirilmez; kopukken gelen örnek / eski görüntü seans durumunu değiştirmez", async () => {
  const h = kur({ seansSuruyor: false });
  h.rerender(girdi({ bagli: false, seansSuruyor: true }));
  await ilerle(KOPMA_ESIGI_MS);
  expect(gonder).not.toHaveBeenCalled();
  h.rerender(girdi({ seansSuruyor: true }));
  h.rerender(girdi({ bagli: false, seansSuruyor: false }));
  await ilerle(KOPMA_ESIGI_MS);
  expect(gidenler()).toEqual(["bildirim.baglanti.koptu"]);
});

it("KRİTİK: bildirilmiş kopmadan sonra dönünce arkada AYNI kimlikle 'yeniden bağlandı', önde bildirim kaldırılır; sonra yeniden kopabilir", async () => {
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  h.rerender(girdi());
  expect(gidenler()).toEqual(["bildirim.baglanti.koptu", "bildirim.baglanti.dondu"]);
  expect(gonder.mock.calls[1][0].kimlik).toBe(BAGLANTI_KIMLIGI);
  expect(kaldir).not.toHaveBeenCalled();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  h.rerender(girdi({ onPlanda: true }));
  expect(gonder).toHaveBeenCalledTimes(3);
  expect(kaldir.mock.calls).toEqual([[BAGLANTI_KIMLIGI]]);
});

it("süzgeç bildirimi göstermediyse (tercih kapalı / önde) dönünce de haber YOK", async () => {
  gonder.mockResolvedValue(false);
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  h.rerender(girdi());
  expect(gonder).toHaveBeenCalledTimes(1);
  expect(kaldir).not.toHaveBeenCalled();
});

it("KRİTİK: bildirim gösterilirken bağlantı dönerse eski 'koptu' haberi kaldırılır; sonraki kopma yine bildirilir", async () => {
  let bitir: (v: boolean) => void = () => undefined;
  gonder.mockImplementationOnce(() => new Promise<boolean>((r) => { bitir = r; }));
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  h.rerender(girdi());
  await act(async () => bitir(true));
  expect(kaldir.mock.calls).toEqual([[BAGLANTI_KIMLIGI]]);
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  expect(gidenler()).toEqual(["bildirim.baglanti.koptu", "bildirim.baglanti.koptu"]);
});

it("gösterilemeden bağlantı dönerse kaldırılacak bir şey yok", async () => {
  let bitir: (v: boolean) => void = () => undefined;
  gonder.mockImplementationOnce(() => new Promise<boolean>((r) => { bitir = r; }));
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS);
  h.rerender(girdi());
  await act(async () => bitir(false));
  expect(kaldir).not.toHaveBeenCalled();
});

it("KRİTİK: telefon uyuduysa (zamanlayıcı geç çalıştı) uyanınca 'koptu' DEMEZ, 30 sn'yi yeniden sayar", async () => {
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  await ilerle(KOPMA_ESIGI_MS - 1_000);
  jest.setSystemTime(Date.now() + UYKU_PAYI_MS + 60_000);
  await ilerle(1_000);
  expect(gonder).not.toHaveBeenCalled();
  await ilerle(KOPMA_ESIGI_MS);
  expect(gonder).toHaveBeenCalledTimes(1);
  h.unmount();
});

it("sökülünce zamanlayıcı bırakılır", async () => {
  const h = kur();
  h.rerender(girdi({ bagli: false }));
  h.unmount();
  await ilerle(2 * KOPMA_ESIGI_MS);
  expect(gonder).not.toHaveBeenCalled();
});

it("metinler: seans sürer + telefon yeniden bağlanıyor (Y567) + durdurma cihazın başında; iki dilde", () => {
  expect(trBildirim.baglanti.koptu).toContain("Seans bilgisayarda sürüyor; telefon yeniden bağlanıyor");
  expect(trBildirim.baglanti.koptu).toContain("cihazın başında ACİL DURDUR'a basın");
  expect(enBildirim.baglanti.koptu).toContain("The session continues on the computer; the phone is reconnecting");
  expect(enBildirim.baglanti.koptu).toContain("press EMERGENCY STOP at the device");
});
