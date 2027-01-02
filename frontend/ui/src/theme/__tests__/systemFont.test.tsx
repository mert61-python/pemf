// Author: mertaygn, cglrgrkn
/**
 * Y871 · Uygulamanın yazı tipi telefonda ve bilgisayarda seçili olandır (`theme/fonts`).
 *  - Telefonda hiçbir yazıya yazı tipi ADI verilmez (verilirse telefonda seçilen ezilir); tarayıcıda `system-ui` başta olan yığın verilir.
 *  - Kutuların boyu ve yazıya ayrılan en yazı tipine göre değişmez: satır yüksekliği ve sözcük eni hesaplanır.
 *  - Ağırlık ve italik stilde yazıldığı gibi kalır; kendi yazı tipi olan yazıya (ikon, eş aralıklı) dokunulmaz.
 *  - Ham SVG yazısı ve tuval sarmalayıcıdan geçmez: aynı yazı tipi ve eşit genişlikte rakam oraya ayrıca verilir.
 *  - JSX çalışma zamanı BİR KEZ sarılır; forwardRef `render`i olan bileşen de yamalanır, boş dönen çizim korunur.
 * Platform.OS modül YÜKLENİRKEN okunduğu için her kip yalıtılmış yüklenir.
 */
import { MAX_FONT_SCALE } from "@/theme/tokens";

type Fonts = typeof import("@/theme/fonts");
const NUMERALS = { fontVariant: ["tabular-nums"] };
type Jsx = { jsx: (type: unknown, props: unknown) => unknown; jsxs: (type: unknown, props: unknown) => unknown };

/** Modülü istenen platformda, kendi `react-native` kopyasıyla yükler. */
function load(os: "android" | "ios" | "web", jsx?: Jsx) {
  let out!: { fonts: Fonts; RN: any };
  jest.isolateModules(() => {
    if (jsx) {
      jest.doMock("react/jsx-runtime", () => jsx);
      jest.doMock("react/jsx-dev-runtime", () => { throw new Error("geliştirme çalışma zamanı yok"); });
    }
    const RN = require("react-native");
    RN.Platform.OS = os;
    out = { RN, fonts: require("@/theme/fonts") };
  });
  return out;
}
afterEach(() => {
  jest.dontMock("react/jsx-runtime");
  jest.dontMock("react/jsx-dev-runtime");
  jest.resetModules();
});

it.each(["android", "ios"] as const)("KRİTİK %s: yazı tipi adı HİÇ verilmez; stil (ağırlık, italik) aynen kalır; boy tavanı ve eşit genişlikte rakam eklenir", (os) => {
  const { fonts, RN } = load(os);
  const style = [{ fontWeight: "800", fontStyle: "italic" }, { color: "red" }];
  for (const type of [RN.Text, RN.TextInput]) {
    const out = fonts.withTextDefaults(type, { style });
    expect(out).toEqual({ style: [NUMERALS, style], maxFontSizeMultiplier: MAX_FONT_SCALE });
    expect(JSON.stringify(out)).not.toContain("fontFamily");
  }
  expect(fonts.SVG_TEXT).toEqual({ fontFeatureSettings: "'tnum'" });
});

it("KRİTİK tarayıcı: `system-ui` başta olan yığın; ağırlık, italik ve boy tavanı kalır", () => {
  const { fonts, RN } = load("web");
  expect(fonts.WEB_FONT_STACK).toMatch(/^system-ui, "Segoe UI", .*sans-serif$/);
  expect(fonts.withTextDefaults(RN.Text, { style: [{ fontWeight: "700", fontStyle: "italic" }, { color: "red" }] })).toEqual({
    style: { ...NUMERALS, fontFamily: fonts.WEB_FONT_STACK, fontWeight: "700", fontStyle: "italic", color: "red" },
    maxFontSizeMultiplier: MAX_FONT_SCALE,
  });
  expect(fonts.withTextDefaults(RN.TextInput, {}).style).toEqual({ ...NUMERALS, fontFamily: fonts.WEB_FONT_STACK });
  expect(fonts.SVG_TEXT).toEqual({ fontFamily: fonts.WEB_FONT_STACK, style: { fontVariant: ["tabular-nums"] } });
});

it("KRİTİK tarayıcı: satır yüksekliği yazı tipinden gelmez (kutular ve düğmeler aynı boyda kalır); stilde yazılı olan önceliklidir", () => {
  const { fonts, RN } = load("web");
  const lineOf = (style: object) => fonts.withTextDefaults(RN.Text, { style }).style.lineHeight;
  expect([13, 15, 24].map((fontSize) => lineOf({ fontSize }))).toEqual([16, 19, 29]);
  expect(lineOf({ fontSize: 15, lineHeight: 22 })).toBe(22);
  expect(fonts.withTextDefaults(RN.Text, { style: { fontVariant: ["small-caps"] } }).style.fontVariant).toEqual(["small-caps"]);
});

it("KRİTİK: sözcüğe ayrılan yer en UZUN sözcüğe, yazı boyuna ve tavanlı yazı boyu ayarına göredir; kalın ve geniş bir yazı tipine de yeter", () => {
  const { longestWordWidth, widthInEm } = load("android").fonts;
  expect(longestWordWidth("Kayıtlarınızın yedeği yok", 15, 1)).toBe(longestWordWidth("Kayıtlarınızın", 15, 1));
  expect(longestWordWidth("Simülasyon", 20, 1.2)).toBe(Math.ceil(widthInEm("Simülasyon") * 24));
  expect(longestWordWidth("Simülasyon", 20, 2)).toBe(longestWordWidth("Simülasyon", 20, MAX_FONT_SCALE));
  // Verdana Bold'da ölçülen enler (yazı boyunun katı): bilinen en geniş sistem yazı tiplerinden
  for (const [word, em] of [["EMERGENCY", 6.9], ["BOBİNLER", 5.87], ["Simülasyon", 6.47], ["Kayıtlarınızın", 7.44], ["Temperature", 7.26], ["100%", 3.4]] as const) expect(widthInEm(word)).toBeGreaterThanOrEqual(em);
});

it("kendi yazı tipi olana dokunulmaz (ikon, eş aralıklı); yazı olmayan öğe ve boş özellik aynen döner", () => {
  const { fonts, RN } = load("web");
  const icon = { style: { fontFamily: "Ionicons", fontWeight: "400" } }, view = { style: { flex: 1 } };
  expect(fonts.withTextDefaults(RN.Text, icon)).toEqual({ ...icon, maxFontSizeMultiplier: MAX_FONT_SCALE });
  expect(fonts.withTextDefaults(RN.View, view)).toBe(view);
  expect(fonts.withTextDefaults(RN.Text, null)).toBeNull();
});

it("KRİTİK: JSX çalışma zamanı bir kez sarılır (tek ve çok çocuklu); `render`i olan bileşen de varsayılanları alır, boş çizim korunur", () => {
  const drawn: any[] = [];
  const jsx: Jsx = { jsx: (_, props) => drawn.push(props), jsxs: (_, props) => drawn.push(props) };
  const { fonts, RN } = load("web", jsx);
  const was = [RN.Text.render, RN.TextInput.render];
  RN.Text.render = () => ({ type: RN.Text, props: { style: { fontWeight: "600" } } });
  RN.TextInput.render = () => null;
  try {
    fonts.applyTextDefaults();
    const wrapped = jsx.jsx;
    fonts.applyTextDefaults();
    expect(jsx.jsx).toBe(wrapped);
    jsx.jsx(RN.Text, { style: { fontWeight: "800" } });
    jsx.jsxs(RN.Text, { children: ["a", "b"] });
    expect(drawn.map((props) => props.style)).toEqual([{ ...NUMERALS, fontWeight: "800", fontFamily: fonts.WEB_FONT_STACK }, { ...NUMERALS, fontFamily: fonts.WEB_FONT_STACK }]);
    expect(RN.Text.render().props).toEqual({ style: { ...NUMERALS, fontWeight: "600", fontFamily: fonts.WEB_FONT_STACK }, maxFontSizeMultiplier: MAX_FONT_SCALE });
    expect(RN.TextInput.render()).toBeNull();
  } finally {
    [RN.Text.render, RN.TextInput.render] = was;
  }
});

it.each([
  ["zaten sarılmış çalışma zamanı ikinci kez sarılmaz", { jsx: String, jsxs: String, __textDefaultsPatched: true }, { jsx: String, jsxs: String, __textDefaultsPatched: true }],
  ["çizim işlevi olmayan modül bozulmaz", {}, { __textDefaultsPatched: true }],
])("%s", (_, runtime, after) => {
  load("web", runtime as unknown as Jsx).fonts.applyTextDefaults();
  expect(runtime).toEqual(after);
});
