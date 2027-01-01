// Jest global setup (audit B-3.2). AsyncStorage native modülü resmî jest mock'u ile değiştirilir
// (config.ts token/device-id saklama testleri için).
// ⚠️ İG-6.199: fetch burada mock'lanMAZ. Global `fetch`, jest-expo ön ayarının kurduğu expo fetch'tir (`expo/src/winter/fetch`);
// yerel istek modülü ön ayarda saplamadır (`ExpoFetchModule.NativeRequest.start() {}`) → istek ağa ÇIKMAZ. fetch'e bakan test kendi
// mock'unu kurar (`global.fetch = jest.fn(...)`) ya da `@/services/apiClient`'i mock'lar.
// YS1f (GitHub frontend-ci, 26-11): jsdom ortamının penceresinde `TextEncoder` YOK. expo'nun tembel `URL` / `URLSearchParams` küreseli
// (expo/src/winter) ilk erişimde `whatwg-url-minimum`u yükler; o modül başında `new TextEncoder()` kurar → "TextEncoder is not defined",
// süit YÜKLENMEZ (Node 20 / 22'de 29 jsdom süiti; bu makinenin Node 26'sında görünmüyordu). Yoksa Node'un standart uygulaması verilir.
if (typeof globalThis.TextEncoder === "undefined") {
  const { TextEncoder: KodlayiciNode, TextDecoder: CozucuNode } = require("util");
  Object.assign(globalThis, { TextEncoder: KodlayiciNode });
  if (typeof globalThis.TextDecoder === "undefined") Object.assign(globalThis, { TextDecoder: CozucuNode });
}
let mockStorage: Record<string, jest.Mock> | null = null;
jest.mock("@react-native-async-storage/async-storage", () =>
  (mockStorage = require("@react-native-async-storage/async-storage/jest/async-storage-mock"))
);

// I18N-0 (T13): i18n TR + SENKRON başlar → mevcut Türkçe metin / rol sorguları DEĞİŞMEDEN geçer. KATI kip: katalogda olmayan anahtar
// `t()` içinde HATA atar (ekrana anahtarı basıp sorguyu sessizce geçirmez). EN'i deneyen test `__bayrakTestiAyarla(true)` +
// `i18n.changeLanguage("en")` kullanır ve sonunda geri alır (bkz. `src/i18n/__tests__/infra.test.tsx`).
(globalThis as { __PEMF_I18N_KATI__?: boolean }).__PEMF_I18N_KATI__ = true;
// I18NI (14-I18N-INCELEME): İngilizce bayrağı AÇIK → başlangıç dili kayıtlı seçim, yoksa CİHAZ YERELİ (`Intl`). Testin dili koşum
// makinesinin yereline bağlı OLMASIN (bu makine tr-TR, CI `ubuntu-latest` genelde en-US → tüm Türkçe sorgular kırmızı olurdu): cihaz yereli
// testlerde tr-TR'ye sabitlenir; yerel → dil kuralı `etkinDil(…, yerel)` ile birim testlerinde ayrıca ölçülür.
jest.mock("@/i18n/lang", () => ({ ...jest.requireActual("@/i18n/lang"), cihazYereli: () => "tr-TR" }));
require("@/i18n");

// audit B-10.2: expo-secure-store native modülü → test'te AsyncStorage-mock'una delege (in-memory;
// AsyncStorage.clear() ikisini de temizler; token round-trip testleri değişmeden çalışır).
jest.mock("expo-secure-store", () => {
  const mod = require("@react-native-async-storage/async-storage");
  const AS = mod.default || mod;
  return {
    setItemAsync: (k: string, v: string) => AS.setItem("secure:" + k, v),
    getItemAsync: (k: string) => AS.getItem("secure:" + k),
    deleteItemAsync: (k: string) => AS.removeItem("secure:" + k),
  };
});

// Gerçek supabase istemcisi 30 sn'de bir oturum yeniler. Zamanlayıcı süitten uzun yaşar: aynı işçide sonraki süit koşarken ateşlenince jest
// "import after the environment has been torn down" der ve bütün testler yeşilken 1 ile çıkar. Süit bitince durdurulur.
const mockSupabaseClients: { auth: { stopAutoRefresh: () => Promise<void> } }[] = [];
jest.mock("@supabase/supabase-js", () => {
  const gercek = jest.requireActual("@supabase/supabase-js");
  return {
    ...gercek,
    createClient: (...a: unknown[]) => {
      const istemci = gercek.createClient(...a);
      mockSupabaseClients.push(istemci);
      return istemci;
    },
  };
});
afterAll(async () => {
  for (const c of mockSupabaseClients.splice(0)) await c.auth.stopAutoRefresh();
});

// 2.4.5 #G6: `waitFor` ve `findBy…` varsayılan olarak 1 sn bekler ve süre dolunca koşula son kez bakmadan düşer. 189 süit ölçüldü (30-12,
// işlemci %100): varsayılan sınırda 0,4 sn'yi aşan bütün beklemeler ekranın ilk çiziminin işlemci süresiydi (en çok 1,08 sn), ürünün gecikmesi
// değil. Koşul sağlanınca bekleme hemen biter; ürünün süresini ölçen test sahte saat kullanır. Kapı: src/__tests__/waitForHeavyFirstRender.
jest.mock("@testing-library/react-native", () => {
  const actual = jest.requireActual("@testing-library/react-native");
  actual.configure({ asyncUtilTimeout: 5000 });
  return actual;
});

// DA-15 / DA-20 (2.4.4): izin kutusu (`PermitBox`) AI Pro panelinde de çiziliyor ve mikrofon iznini expo-audio'dan okuyor; yerel modül
// testte yüklenemez ("Cannot find native module 'ExpoAudio'"). VARSAYILAN: izin henüz verilmemiş; ses testleri kendi sahtesini kurar.
jest.mock("expo-audio", () => ({ getRecordingPermissionsAsync: async () => ({ granted: false }) }));

// [S5, 2026-09-04] SafeAreaProvider VARSAYILAN mock'u. Üretimde sağlayıcı `app/_layout.tsx`te
// köktedir; testler ise bileşenleri sağlayıcısız render ediyor ve `useSafeAreaInsets()`
// "No safe area value available" diye ATIYOR. Güvenli alanı okuyan bileşen sayısı arttıkça
// (kabuk, ACİL DURDUR, Toast, açılış kapısı, modallar) her test dosyasına aynı mock kopyalanır
// hâle gelmişti — tek yerden sıfır inset veriliyor.
// ⚠️ Çentik/inset DAVRANIŞINI ölçen testler kendi `jest.mock`'unu yazar; dosya bazlı mock BUNU EZER.
// Web testlerinde (jsdom) sağlayıcı çocuklarını hemen çizer: gerçeği önce ölçer, jsdom'da yerleşim yoktur.
jest.mock("react-native-safe-area-context", () => {
  const children = ({ children: inside }: { children?: unknown }) => inside;
  return {
    ...jest.requireActual("react-native-safe-area-context"),
    ...("document" in globalThis ? { SafeAreaProvider: children, SafeAreaView: children } : {}),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

// 2.4.5 #4: iPhone'da (jest-expo varsayılanı) pencere, kapanmakta olanı gerçek süreyle bekler; sahte Modal'ın kapanışı yoktur. VARSAYILAN: sıra
// beklenmez. Kuralı ölçen test gerçeğini kurar (windowTurn.S245); her pencerenin ona bağlı olduğunu envanter kapısı ölçer (INCD68).
jest.mock("@/hooks/useWindowTurn", () => ({ useWindowTurn: (open: boolean, closing: boolean) => ({ visible: open || closing }), whenWindowsLeft: (run: () => void) => run() }));

// 2.4.5 #TS (Y847): test, dosyadaki öteki testlerin bıraktığı duruma bağlı kalmasın; gece süit karışık sırada koşar (tools/testkit/README.md).
// (1) Depo her testte boş başlar. Sahtesinin işlevleri `jest.fn`dir: `spyOn(AsyncStorage, …).mockRestore()` uygulamayı siler, depo dosyanın sonuna dek `undefined` döner.
// Depo burada YÜKLENMEZ: yüklenirse kendi sahtesini yazan test dosyasınınki (`jest.mock`) yok sayılır. Uygulamalar ilk görüldüğünde saklanır.
const storageMethods = new WeakMap<object, (readonly [jest.Mock, ReturnType<jest.Mock["getMockImplementation"]>])[]>();
async function freshStorage(storage: Record<string, jest.Mock>): Promise<void> {
  const known = storageMethods.get(storage) ?? Object.values(storage).filter((f) => jest.isMockFunction(f)).map((f) => [f, f.getMockImplementation()] as const);
  storageMethods.set(storage, known);
  for (const [method, original] of known) method.mockImplementation(original);
  await storage.clear();
}
// (2) Çift basış koruması son ekran / pencere değişiminin anını modülde tutar: önceki testin sökülen ekranı bu testin Başlat'ını 0,5 sn yutuyordu.
// Korumayı yükleyen dosyada her testten önce o an çok eskiye alınır (pencere kapanışı yalnız kancanın temizliğiyle yazılır).
let mockTapGuard: typeof import("@/hooks/useTapGuard") | null = null;
jest.mock("@/hooks/useTapGuard", () => (mockTapGuard = jest.requireActual("@/hooks/useTapGuard")));
function forgetPresses(guard: typeof import("@/hooks/useTapGuard")): void {
  const react = require("react") as { useLayoutEffect: unknown };
  const [hook, clock] = [react.useLayoutEffect, Date.now];
  react.useLayoutEffect = (effect: () => (() => void) | undefined) => effect()?.();
  Date.now = () => 0;
  try {
    guard.useMarkOnClose(true);
    guard.markWindowPress();
  } finally {
    Date.now = clock;
    react.useLayoutEffect = hook;
  }
}
beforeEach(async () => {
  expect.hasAssertions(); // (3) tek bir `expect` koşmadan biten test yeşil sayılmaz (Python eşi: pemf_testkit/measured.py)
  if (mockStorage) await freshStorage(mockStorage);
  if (mockTapGuard) forgetPresses(mockTapGuard);
});

// 2.4.5 YE-1: yarım hasta formu ekran kapanınca bellekte kalır; bir testin yarım formu sonraki testte açılmasın.
beforeEach(() => {
  const { dropHeldForm, keepHeldFormFor } = require("@/utils/heldPatientForm") as typeof import("@/utils/heldPatientForm");
  dropHeldForm();
  keepHeldFormFor("");
});
