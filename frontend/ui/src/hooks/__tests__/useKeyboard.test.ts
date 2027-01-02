// Author: mertaygn, cglrgrkn
/**
 * useKeyboard + klavye için tek yer açma yolu  [S4 adım 1, 2026-09-04 responsive denetimi]
 * ================================================================================
 * ÖLÇÜLEN DURUM: `KeyboardAvoidingView` uygulamada YALNIZ AuthScreen'de vardı ve orada da
 * `Platform.OS === "ios" ? "padding" : undefined` diyordu. Android 11+ (API 30) edge-to-edge
 * pencerede aktivite klavyeyle DARALMAZ (gradle.properties edgeToEdgeEnabled=true; manifest
 * adjustResize tek başına yetmez) → Android'de hiçbir kaçınma olmuyordu.
 *
 * TEK KURAL (2.4.5 GE-K1, GE-2): kenardan kenara çizimde hiçbir pencere klavyeyle daralmaz; yeri `KeyboardRoom` açar, bütün sürümlerde aynı.
 *
 * ⚠️ MUTASYON: bir yüzey `KeyboardAvoidingView`'a dönerse ilk vaka; web dalı (abone olmama) kaldırılırsa web vakası KIRILIR.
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

describe("klavye için tek yer açma yolu", () => {
  // `KeyboardAvoidingView` sonraki haberi bekler ve ACİL DURDUR'un payından ayrı hesap yapar; Modal içinde kapalı unutulunca PIN kutusu klavyenin
  // altında kalmıştı (GE-K1). Sürüm ayıran kural da yok (GE-2): kenardan kenara çizim bütün Android'lerde açık.
  it("KRİTİK: kaynakta KeyboardAvoidingView yok; yeri KeyboardRoom açar", () => {
    const fs = jest.requireActual("fs") as typeof import("fs");
    const path = jest.requireActual("path") as typeof import("path");
    const src = path.resolve(__dirname, "../..");
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === "__tests__" ? [] : walk(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
    // sağlam: kaynak-metni — envanter: klavyeye ikinci bir yer açma yolu eklenmesini yakalar; yer açmayı GE-K1 testi ölçer
    const all = walk(src).map((f) => [path.basename(f), fs.readFileSync(f, "utf8")] as const);
    const using = (re: RegExp) => all.filter(([, text]) => re.test(text)).map(([name]) => name).sort();
    expect(using(/<KeyboardAvoidingView|import \{[^}]*\bKeyboardAvoidingView\b/)).toEqual([]);
    expect(using(/<KeyboardRoom\b/)).toEqual(["AppShell.tsx", "AuthScreen.tsx", "DevicePairingGuide.tsx", "ScrollableModalCard.tsx"]);
  });
});

describe("useKeyboard durumu", () => {
  it.each([24, 28, 29, 30, 34, 36])("KRİTİK (GE-2): Android API %i de aynı kuralla çalışır", (api) => {
    const { kayit, tut, yayinla } = kos("android", api);
    expect(Object.keys(kayit).sort()).toEqual(["keyboardDidHide", "keyboardDidShow"]);
    yayinla("keyboardDidShow", { endCoordinates: { height: 300 } });
    expect(tut.durum).toEqual({ acik: true, yukseklik: 300 });
  });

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
