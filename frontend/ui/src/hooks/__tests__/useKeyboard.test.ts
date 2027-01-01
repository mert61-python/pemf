// Author: mertaygn, cglrgrkn
/**
 * useKeyboard + KAV davranış sabitleri  [S4 adım 1, 2026-09-04 responsive denetimi]
 * ================================================================================
 * ÖLÇÜLEN DURUM: `KeyboardAvoidingView` uygulamada YALNIZ AuthScreen'de vardı ve orada da
 * `Platform.OS === "ios" ? "padding" : undefined` diyordu. Android 11+ (API 30) edge-to-edge
 * pencerede aktivite klavyeyle DARALMAZ (gradle.properties edgeToEdgeEnabled=true; manifest
 * adjustResize tek başına yetmez) → Android'de hiçbir kaçınma olmuyordu.
 *
 * TEK KURAL: kenardan kenara çizimde hiçbir pencere klavyeyle daralmaz → iOS ve Android'in BÜTÜN sürümlerinde 'padding' (GE-2: React Native kenardan
 * kenarayı sürüm ayırmadan uygular). 2.4.5'e dek Modal için Android'de kapalı ayrı bir sabit vardı; S23 Ultra'da PIN kutusu klavyenin altında kaldı (GE-K1).
 *
 * ⚠️ MUTASYON: sabit Android'de kapanırsa 2. vaka; web dalı (abone olmama) kaldırılırsa web vakası KIRILIR.
 */
type Dinleyici = (e?: { endCoordinates?: { height?: number } }) => void;

/** Parça çizilirken klavye zaten açıksa yüksekliği (ölçüsü bilinmiyorsa 0); kapalıysa `null`. */
let acikYukseklik: number | null = null;

/** Verilen platformda modülü taze yükler; Keyboard dinleyicilerini yakalar. */
function yukle(os: "ios" | "android" | "web", version: number | string = 34) {
  jest.resetModules();
  const kayit: Record<string, Dinleyici> = {};
  const kaldirildi: string[] = [];
  jest.doMock("react-native", () => {
    const gercek = jest.requireActual("react-native");
    return new Proxy(gercek, {
      get(hedef, anahtar) {
        if (anahtar === "Platform") return { ...gercek.Platform, OS: os, Version: version };
        if (anahtar === "Keyboard") {
          return {
            addListener: (ad: string, cb: Dinleyici) => {
              kayit[ad] = cb;
              return { remove: () => kaldirildi.push(ad) };
            },
            isVisible: () => acikYukseklik !== null,
            metrics: () => (acikYukseklik ? { height: acikYukseklik } : undefined),
          };
        }
        return Reflect.get(hedef, anahtar);
      },
    });
  });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require("@/hooks/useKeyboard") as typeof import("@/hooks/useKeyboard");
  return { mod, kayit, kaldirildi };
}

/** Hook'u çalıştırır ve son durumu döndürür (taze React kaydından). */
function kos(os: "ios" | "android" | "web", version: number | string = 34) {
  const { mod, kayit, kaldirildi } = yukle(os, version);
  /* eslint-disable @typescript-eslint/no-require-imports */
  const React = require("react");
  const TestRenderer = require("react-test-renderer");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const tut: { durum?: { acik: boolean; yukseklik: number }; agac?: { unmount: () => void } } = {};
  function Sonda() {
    tut.durum = mod.useKeyboard();
    return null;
  }
  TestRenderer.act(() => {
    tut.agac = TestRenderer.create(React.createElement(Sonda));
  });
  const yayinla = (ad: string, e?: { endCoordinates?: { height?: number } }) => {
    TestRenderer.act(() => {
      kayit[ad]?.(e);
    });
  };
  return { mod, kayit, kaldirildi, tut, yayinla };
}

afterEach(() => {
  acikYukseklik = null;
  jest.resetModules();
  jest.dontMock("react-native");
});

describe("KAV davranış sabitleri", () => {
  it("iOS: 'padding'", () => {
    const { mod } = yukle("ios");
    expect(mod.KAV_BEHAVIOR_PENCERE).toBe("padding");
  });

  it.each([24, 29, 30, 36])("KRİTİK (GE-2): Android API %i → 'padding'; ACİL DURDUR'un payı da sürüm ayırmaz, ikisi çelişmez", (api) => {
    expect(yukle("android", api).mod.KAV_BEHAVIOR_PENCERE).toBe("padding");
  });

  it("KRİTİK (GE-K1): pencereler için ayrı, Android'de kapalı bir sabit YOK — Modal da klavyeyle daralmaz", () => {
    expect(Object.keys(yukle("android", 36).mod).filter((k) => k.startsWith("KAV"))).toEqual(["KAV_BEHAVIOR_PENCERE"]);
  });

  it("web: undefined", () => {
    const { mod } = yukle("web");
    expect(mod.KAV_BEHAVIOR_PENCERE).toBeUndefined();
  });
});

describe("useKeyboard durumu", () => {
  it("Android: didShow yüksekliği yuvarlayarak verir, didHide sıfırlar", () => {
    const { tut, yayinla } = kos("android", 34);
    expect(tut.durum).toEqual({ acik: false, yukseklik: 0 });
    yayinla("keyboardDidShow", { endCoordinates: { height: 312.4 } });
    expect(tut.durum).toEqual({ acik: true, yukseklik: 312 });
    yayinla("keyboardDidHide");
    expect(tut.durum).toEqual({ acik: false, yukseklik: 0 });
  });

  it("KRİTİK (GE-3): klavye zaten açıkken çizilen parça onu baştan bilir; kapanış haberiyle sıfırlanır", () => {
    acikYukseklik = 287.6;
    const { tut, yayinla } = kos("android", 34);
    expect(tut.durum).toEqual({ acik: true, yukseklik: 288 });
    yayinla("keyboardDidHide");
    expect(tut.durum).toEqual({ acik: false, yukseklik: 0 });
    acikYukseklik = 0;
    expect(kos("android", 34).tut.durum).toEqual({ acik: true, yukseklik: 0 });
    acikYukseklik = 300;
    expect(kos("web").tut.durum).toEqual({ acik: false, yukseklik: 0 });
  });

  it("iOS: will* olaylarını dinler (did* değil — animasyonla eşzamanlı)", () => {
    const { kayit, yayinla, tut } = kos("ios");
    expect(Object.keys(kayit).sort()).toEqual(["keyboardWillHide", "keyboardWillShow"]);
    yayinla("keyboardWillShow", { endCoordinates: { height: 291 } });
    expect(tut.durum).toEqual({ acik: true, yukseklik: 291 });
  });

  it("KRİTİK: web'de HİÇ abone olunmaz (RNW Keyboard olayı yaymaz)", () => {
    const { kayit, tut } = kos("web");
    expect(Object.keys(kayit)).toHaveLength(0);
    expect(tut.durum).toEqual({ acik: false, yukseklik: 0 });
  });

  it("yükseklik gelmezse 0 kabul edilir (çökme yok)", () => {
    const { tut, yayinla } = kos("android", 34);
    yayinla("keyboardDidShow", {});
    expect(tut.durum).toEqual({ acik: true, yukseklik: 0 });
  });

  it("unmount'ta dinleyiciler kaldırılır (sızıntı yok)", () => {
    const { tut, kaldirildi } = kos("android", 34);
    TestRendererUnmount(tut);
    expect(kaldirildi.sort()).toEqual(["keyboardDidHide", "keyboardDidShow"]);
  });
});

/** Taze kayıttaki renderer ile unmount (üstteki React örneğiyle karışmasın). */
function TestRendererUnmount(tut: { agac?: { unmount: () => void } }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const TestRenderer = require("react-test-renderer");
  TestRenderer.act(() => {
    tut.agac?.unmount();
  });
}
