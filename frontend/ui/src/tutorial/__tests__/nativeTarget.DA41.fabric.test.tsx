// Author: mertaygn, cglrgrkn
/**
 * DA-41 — telefon uygulamasında dersin gösterdiği düğmenin yeri. GERÇEK: React Native'in telefondaki çizicisi (Fabric) ve gerçek
 * View / Text / Pressable / ScrollView / TextInput — çizim ağacının biçimi değişirse bu dosya kırmızı olur. SAHTE: yerleşim (testID → yer).
 */
jest.mock("../../../node_modules/react-native/src/private/webapis/dom/nodes/specs/NativeDOM", () => ({ __esModule: true, default: { linkRootNode: () => ({}) } }));
jest.mock("react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry", () => ({
  __esModule: true, register: (n: string) => n, customBubblingEventTypes: {}, customDirectEventTypes: {},
  get: (n: string) => ({ uiViewClassName: n, validAttributes: { testID: true, accessibilityLabel: true }, bubblingEventTypes: {}, directEventTypes: {} }),
}));
jest.mock("react-native/Libraries/NativeComponent/NativeComponentRegistry", () => ({
  get: (n: string) => n, getWithFallback_DEPRECATED: (n: string) => n, setRuntimeConfigProvider: () => undefined, unstable_hasStaticViewConfig: () => true,
}));
jest.mock("react-native/Libraries/ReactNative/requireNativeComponent", () => ({ __esModule: true, default: (n: string) => n }));
const mockScrollTo = jest.fn();
jest.mock("react-native/Libraries/Components/ScrollView/ScrollViewCommands", () => ({ __esModule: true, default: { scrollTo: (_r: unknown, ...a: unknown[]) => mockScrollTo(...a) } }));
// jest ön ayarının sahte bileşenleri yerine gerçekleri
jest.mock("react-native/Libraries/Components/View/View", () => jest.requireActual("react-native/Libraries/Components/View/View"));
jest.mock("react-native/Libraries/Components/View/ViewNativeComponent", () => jest.requireActual("react-native/Libraries/Components/View/ViewNativeComponent"));
jest.mock("react-native/Libraries/Text/Text", () => jest.requireActual("react-native/Libraries/Text/Text"));
jest.mock("react-native/Libraries/Components/ScrollView/ScrollView", () => jest.requireActual("react-native/Libraries/Components/ScrollView/ScrollView"));
jest.mock("react-native/Libraries/Components/TextInput/TextInput", () => jest.requireActual("react-native/Libraries/Components/TextInput/TextInput"));

import React, { createElement, type ReactNode } from "react";
import { Pressable, ScrollView, Text, TextInput, TurboModuleRegistry, View } from "react-native";

import type { Hedef } from "@/tutorial/engine";
import { findNativeTarget } from "@/tutorial/nativeTarget";

type Dugum = { ad: string; props: { testID?: string; accessibilityLabel?: string }; cocuk: unknown[] };
const klon = (n: Dugum, props: object = {}): Dugum => ({ ...n, cocuk: [], props: { ...n.props, ...props } });
(globalThis as { nativeFabricUIManager?: object }).nativeFabricUIManager = {
  createNode: (_t: number, ad: string, _k: number, props: object): Dugum => ({ ad, props: { ...props }, cocuk: [] }),
  cloneNode: (n: Dugum) => klon(n), cloneNodeWithNewChildren: (n: Dugum) => klon(n),
  cloneNodeWithNewProps: klon, cloneNodeWithNewChildrenAndProps: klon,
  createChildSet: () => [], appendChild: (a: Dugum, b: unknown) => (a.cocuk.push(b), a), appendChildToSet: (s: unknown[], b: unknown) => void s.push(b),
  completeRoot: () => undefined, registerEventHandler: () => undefined, setIsJSResponder: () => undefined,
  unstable_DefaultEventPriority: 32, unstable_getCurrentEventPriority: () => 32,
};
const Fabric = jest.requireActual("react-native/Libraries/Renderer/implementations/ReactFabric-dev") as { render: (e: ReactNode, kok: number, cb: null, eszamanli: boolean) => void };

/** Ekran 400 × 800; halka katmanı üst şeridin altından (y = 50) başlar. */
let yerler: Record<string, number[]>;
let kayma: number[];
const dom = {
  getBoundingClientRect: jest.fn((n: Dugum) => yerler[n.props.testID ?? n.props.accessibilityLabel ?? n.ad] ?? [0, 0, 0, 0]),
  getScrollPosition: () => kayma,
};
const katman = React.createRef<View>();
let kokNo = 1;
const cizim = () => new Promise((c) => setTimeout(c, 30));
async function ciz(cocuk: ReactNode) {
  kokNo += 10;
  const no = kokNo;
  const yap = async (c: ReactNode) => {
    Fabric.render(<View>{c}<View ref={katman} testID="katman" /></View>, no, null, true);
    await cizim();
  };
  await yap(cocuk);
  return yap;
}
const Dugme = ({ ad, id, etiket }: { ad?: string; id?: string; etiket?: string }) => <Pressable testID={id} accessibilityLabel={etiket}><Text>{ad}</Text></Pressable>;
const bul = (h: Hedef) => findNativeTarget(katman.current, h);

let modul: jest.SpyInstance;
beforeAll(() => expect(ScrollView).toBeTruthy()); // tembel yüklenir; ölçü modülü sahtelenmeden önce yüklensin
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  yerler = { katman: [0, 50, 400, 750] };
  kayma = [0, 0];
  mockScrollTo.mockClear();
  modul = jest.spyOn(TurboModuleRegistry, "get").mockImplementation(((ad: string) => (ad === "NativeDOMCxx" ? dom : null)) as never);
});
afterEach(() => modul.mockRestore());

it("KRİTİK: testID'li öğe → 4 px paylı halka, katmanın kendi başlangıcına göre; adı da okunur", async () => {
  yerler.kaydet = [20, 150, 100, 44];
  await ciz(<Dugme id="kaydet" ad="Kaydet" />);
  expect(bul("kaydet")).toEqual({ rect: { x: 16, y: 96, w: 108, h: 52 }, name: "Kaydet", reveal: null });
  expect(bul("yok")).toBeNull();
});

it("KRİTİK: adla arama — etiket / yer tutucu / yazı; aynı adın ekranda yer kaplayanı; düz yazı düğme sayılmaz; dersin kendi balonu sayılmaz", async () => {
  Object.assign(yerler, { b: [0, 200, 50, 50], arama: [0, 300, 50, 50], uzun: [0, 400, 50, 50] });
  await ciz(
    <>
      <View testID="ogretici-ust-bant"><Dugme id="balonda" etiket="Kapat" /></View>
      <Text>Kaydet</Text>
      <Dugme id="a" ad="Kaydet" />
      <Dugme id="b" ad="Kaydet" />
      <TextInput testID="arama" placeholder="Ara" />
      <Dugme id="uzun" etiket="Pamuk için seans başlat" ad="Seans" />
    </>,
  );
  const y = (ad: string) => bul({ ad: () => ad })?.rect?.y;
  expect([y("Kaydet"), y("Ara"), y("Pamuk için seans başlat"), y("Seans")]).toEqual([146, 246, 346, undefined]);
  expect(bul({ ad: () => "Kapat" })).toBeNull();
});

it("KRİTİK SIRA: kap içinde arama ve kapsayan kutu — ağaç yeniden çizildikten sonra da (iki kopya)", async () => {
  Object.assign(yerler, { a: [0, 100, 50, 50], b: [0, 200, 50, 50], c: [60, 200, 50, 50], kart: [0, 190, 120, 70] });
  const Ekran = ({ n }: { n: number }) => (
    <View key="e">
      <Text>{`tur ${n}`}</Text>
      <Dugme id="a" ad="Durdur" />
      <View testID="kart"><Dugme id="b" ad="Durdur" /><Dugme id="c" ad={`Tur ${n}`} /></View>
    </View>
  );
  const yeniden = await ciz(<Ekran n={0} />);
  for (const n of [1, 2, 3]) {
    await yeniden(<Ekran n={n} />);
    expect(bul({ ad: () => "Durdur", kap: "kart" })?.rect?.y).toBe(146);
    expect(bul({ kapsayan: ["b", { ad: () => `Tur ${n}` }] })?.rect).toEqual({ x: -4, y: 136, w: 128, h: 78 });
  }
  // Ölçüm bir çizimin ORTASINA denk gelirse öğenin üst bağı henüz ekrana çıkmamış kopyayı gösterir (React `completeWork`) → öğe yine bulunur.
  type Dal = { type: unknown; memoizedProps: { testID?: string }; child: Dal | null; sibling: Dal | null; return: Dal | null; alternate: Dal | null; stateNode: { current: Dal } };
  let kok = (katman.current as unknown as { __internalInstanceHandle: Dal }).__internalInstanceHandle;
  while (kok.return) kok = kok.return;
  const ara = (f: Dal | null): Dal | null => (!f ? null : f.type === "RCTView" && f.memoizedProps?.testID === "kart" ? f : ara(f.child) ?? ara(f.sibling));
  const kart = ara(kok.stateNode.current)!;
  kart.child!.return = kart.alternate;
  expect(bul({ ad: () => "Durdur", kap: "kart" })?.rect?.y).toBe(146);
  expect([bul({ ad: () => "Durdur", kap: "yok" }), bul({ kapsayan: ["b", "yok"] }), bul({ kapsayan: ["yok"] })]).toEqual([null, null, null]);
});

it("KRİTİK (Y806): `ilk` — ekranda olan ilk öğe; Geçmiş menüde görünmüyorsa Daha Fazla'nın halkası", async () => {
  Object.assign(yerler, { "menu-daha-fazla": [320, 700, 80, 60], "menu-gecmis": [240, 700, 80, 60] });
  const h: Hedef = { ilk: ["menu-gecmis", "menu-daha-fazla"] };
  const yeniden = await ciz(<Dugme id="menu-daha-fazla" ad="Daha Fazla" />);
  expect([bul(h)?.name, bul({ ilk: ["yok"] })]).toEqual(["Daha Fazla", null]);
  await yeniden(<><Dugme id="menu-daha-fazla" ad="Daha Fazla" /><Dugme id="menu-gecmis" ad="Geçmiş" /></>);
  expect(bul(h)?.name).toBe("Geçmiş");
});

it("KRİTİK (Y221): halka ACİL DURDUR'a değecekse çizilmez, ad söylenir; ders ACİL DURDUR'u gösteriyorsa çizilir", async () => {
  Object.assign(yerler, { d: [0, 690, 400, 44], "acil-durdur-cubugu": [0, 736, 400, 60], "EMERGENCY STOP": [0, 100, 90, 44], x: [0, 146, 90, 44] });
  await ciz(
    <>
      <Dugme id="d" ad="Dışa aktar" />
      <Dugme id="x" ad="Yanında" />
      <View testID="acil-durdur-cubugu"><Dugme etiket="EMERGENCY STOP" /></View>
      <View testID="kart"><Dugme id="acil-durdur-olculmez" /></View>
    </>,
  );
  expect(bul("d")).toEqual({ rect: null, name: "Dışa aktar", reveal: null });
  expect(bul("x")?.rect).toBeNull();
  expect(bul({ ad: () => "EMERGENCY STOP" })?.rect).toEqual({ x: -4, y: 46, w: 98, h: 52 });
  expect(bul("acil-durdur-cubugu")?.rect).not.toBeNull();
});

it("KRİTİK SIRA: listede aşağıda kalan öğe → halka yok, ortalayacak kadar kaydırılır; görünür olunca halka", async () => {
  Object.assign(yerler, { liste: [0, 100, 400, 600], alt: [0, 1000, 200, 100] });
  kayma = [0, 40];
  await ciz(<ScrollView testID="liste"><Dugme id="alt" ad="Altta" /></ScrollView>);
  const once = bul("alt")!;
  expect([once.rect, once.name]).toEqual([null, "Altta"]);
  once.reveal!();
  expect(mockScrollTo.mock.calls).toEqual([[0, 690, true]]); // 40 + (1050 − 400)
  yerler.alt = [0, 350, 200, 100];
  expect(bul("alt")).toMatchObject({ rect: { x: -4, y: 296 }, reveal: null });
  yerler.alt = [0, -5000, 200, 100]; // en başın yukarısına kaydırılmaz
  bul("alt")!.reveal!();
  expect(mockScrollTo).toHaveBeenLastCalledWith(0, 0, true);
});

it("KRİTİK: RN penceresi açıkken ve öğe ekranın dışındayken / ölçüsüzken halka yok", async () => {
  Object.assign(yerler, { d: [0, 200, 50, 50], disarida: [500, 200, 50, 50] });
  const yeniden = await ciz(<><Dugme id="d" /><Dugme id="disarida" /><Dugme id="olcusuz" ad="Ölçüsüz" /></>);
  expect([bul("d")?.rect !== null, bul("d")?.name, bul("disarida")?.rect, bul("olcusuz")]).toEqual([true, null, null, { rect: null, name: "Ölçüsüz", reveal: null }]);
  await yeniden(<><Dugme id="d" />{createElement("RCTModalHostView" as never)}</>);
  expect(bul("d")).toBeNull();
});

it("KRİTİK: ölçü modülü yoksa / hata verirse / katman çizilmemişse `null` — ders vurgusuz sürer, hata fırlatılmaz", async () => {
  yerler.d = [0, 200, 50, 50];
  await ciz(<Dugme id="d" />);
  expect([findNativeTarget(null, "d"), findNativeTarget({}, "d"), findNativeTarget({ __internalInstanceHandle: {} }, "d")]).toEqual([null, null, null]);
  dom.getBoundingClientRect.mockImplementationOnce(() => { throw new Error("değişti"); });
  expect(bul("d")).toBeNull();
  modul.mockImplementation(() => null);
  expect(bul("d")).toBeNull();
});

it("KRİTİK (GK6 YENİ-B9): alt menünün arkasına ya da başlığın altına uzanan öğede halka görünen kısmı sarar; tümüyle görünende dört yandan 4 px dışarıda", async () => {
  Object.assign(yerler, { liste: [0, 100, 400, 700], "kabuk-alt-menu": [0, 738, 400, 62], hedef: [27, 455, 336, 320], "menu-ai": [4, 742, 82, 54] });
  await ciz(
    <>
      <ScrollView testID="liste"><View testID="hedef"><Text>Fotoğraf</Text></View></ScrollView>
      <View testID="kabuk-alt-menu"><Dugme id="menu-ai" ad="Kedim" /></View>
    </>,
  );
  const halka = () => bul("hedef")?.rect;
  expect(halka()).toEqual({ x: 23, y: 401, w: 344, h: 287 }); // 451 … 738
  yerler.hedef = [27, 60, 336, 320];
  expect(halka()).toEqual({ x: 23, y: 50, w: 344, h: 284 }); // 100 … 384
  yerler.hedef = [27, 455, 336, 283];
  expect(halka()).toEqual({ x: 23, y: 401, w: 344, h: 291 });
  yerler.hedef = [27, 745, 336, 40];
  expect(bul("hedef")).toEqual({ rect: null, name: "Fotoğraf", reveal: null });
  expect(bul("menu-ai")?.rect).toEqual({ x: 0, y: 688, w: 90, h: 62 });
  delete yerler.liste; // kaydırıcı ölçülemiyor: halka yalnız menüye göre kesilir
  yerler.hedef = [27, 60, 336, 320];
  expect(halka()).toEqual({ x: 23, y: 6, w: 344, h: 328 });
});
