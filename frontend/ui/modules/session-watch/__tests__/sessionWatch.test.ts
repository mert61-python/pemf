/**
 * DA-30 · modules/session-watch — yerel modülün JS yüzü:
 *  - modül yoksa (web / iOS / eski APK) hiçbir işlev atmaz, görev kaydedilmez;
 *  - "çalışıyor" yalnız görev GERÇEKTEN başlayınca duyurulur; durdurunca görevin sözü çözülür VE yerel `finish` çağrılır: React Native 0.85'te
 *    sözün çözüldüğü yerel tarafa ulaşmaz, «Seans izleniyor» bildirimi 4 saat kalıyordu (2.4.5 #10; 0.86 kendisi de bildirir);
 *  - durdurma görev başlamadan gelirse görev başlar başlamaz biter (yerel tarafa erken "durdur" gitmez — uygulama ölürdü).
 * SAHTE: expo-modules-core + react-native (platform sınırı; modül YÜKLENİRKEN okur → izole yüklenir, bkz. KP3-apk-installer-wrapper).
 */
type Mod = typeof import("../index");
const METIN = { title: "Seans izleniyor", text: "metin", channelName: "Seans izleme" };

function yukle(os: string, yerli: unknown) {
  let m: Mod | undefined;
  const gorevler = new Map<string, () => () => Promise<void>>();
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({
      Platform: { OS: os }, AppRegistry: { registerHeadlessTask: (ad: string, g: () => () => Promise<void>) => gorevler.set(ad, g) },
    }));
    jest.doMock("expo-modules-core", () => ({ requireOptionalNativeModule: jest.fn(() => yerli) }));
    m = require("../index");
  });
  jest.dontMock("react-native");
  jest.dontMock("expo-modules-core");
  /** Yerel hizmet görevi başlatır; dönen işlev görev bitti mi söyler. */
  const gorevBasla = () => {
    let bitti = false;
    void gorevler.get("PemfSessionWatch")!()().then(() => { bitti = true; });
    return async () => { await Promise.resolve(); await Promise.resolve(); return bitti; };
  };
  return { m: m!, gorevler, gorevBasla };
}

it.each([["ios", {}], ["android", null]])("modül yoksa (%s) görev kaydı yok, işlevler sessiz", async (os, yerli) => {
  const { m, gorevler } = yukle(os, yerli);
  expect(m.sessionWatchSupported()).toBe(false);
  expect(gorevler.size).toBe(0);
  await expect(m.startSessionWatch(METIN)).resolves.toBe(false);
  expect(() => m.stopSessionWatch()).not.toThrow();
});

it("KRİTİK: 'çalışıyor' görev başlayınca duyurulur; durdurunca görev biter ve bir kez duyurulur", async () => {
  const start = jest.fn(async () => true);
  const finish = jest.fn();
  const { m, gorevBasla } = yukle("android", { start, finish });
  const duyuru: boolean[] = [];
  const birak = m.onSessionWatchChange((a) => duyuru.push(a));
  expect(m.sessionWatchSupported()).toBe(true);
  await expect(m.startSessionWatch(METIN)).resolves.toBe(true);
  expect(start).toHaveBeenCalledWith("Seans izleniyor", "metin", "Seans izleme");
  expect(duyuru).toEqual([]);
  const bittiMi = gorevBasla();
  expect(duyuru).toEqual([true]);
  expect(await bittiMi()).toBe(false);
  expect(finish).not.toHaveBeenCalled();
  m.stopSessionWatch();
  m.stopSessionWatch();
  expect(await bittiMi()).toBe(true);
  expect(finish).toHaveBeenCalledTimes(1);
  expect(duyuru).toEqual([true, false]);
  birak();
  void m.startSessionWatch(METIN);
  gorevBasla();
  expect(duyuru).toHaveLength(2);
});

it("KRİTİK (sıra): durdurma görevden ÖNCE gelirse görev hemen biter, 'çalışıyor' duyurulmaz", async () => {
  const finish = jest.fn();
  const { m, gorevBasla } = yukle("android", { start: async () => true, finish });
  const duyuru: boolean[] = [];
  m.onSessionWatchChange((a) => duyuru.push(a));
  await m.startSessionWatch(METIN);
  m.stopSessionWatch();
  expect(finish).not.toHaveBeenCalled(); // hizmet daha ön plana geçmedi
  expect(await gorevBasla()()).toBe(true);
  expect(finish).toHaveBeenCalledTimes(1);
  expect(duyuru).toEqual([]);
});

it("Android reddederse ya da çağrı atarsa false", async () => {
  await expect(yukle("android", { start: async () => false }).m.startSessionWatch(METIN)).resolves.toBe(false);
  await expect(yukle("android", { start: async () => { throw new Error("yerel"); } }).m.startSessionWatch(METIN)).resolves.toBe(false);
});
