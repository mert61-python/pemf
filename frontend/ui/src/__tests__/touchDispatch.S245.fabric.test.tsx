// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (Expo 58) · HASTA GÜVENLİĞİ: ekranda başka parmak dururken basış, basan parmak kalkar kalkmaz sayılır.
 * GERÇEK: React Native'in telefondaki çizicisi (Fabric) ve kendi basış kodu; dokunuşlar çizicinin olay kapısından verilir. SAHTE: yerleşim.
 * React Native yükseltilince bu dosya kırmızıysa `touchDispatch.native.ts` artık işe yaramıyordur: ACİL DURDUR gecikir.
 */
jest.mock("../../node_modules/react-native/src/private/webapis/dom/nodes/specs/NativeDOM", () => ({
  __esModule: true, default: { linkRootNode: () => ({}), measure: (_n: unknown, cb: (...v: number[]) => void) => cb(0, 0, 200, 48, 0, 0) },
}));
jest.mock("react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry", () => ({
  __esModule: true, register: (n: string) => n, customDirectEventTypes: {},
  customBubblingEventTypes: Object.fromEntries(["TouchStart", "TouchEnd"].map((n) => [`top${n}`, { phasedRegistrationNames: { bubbled: `on${n}`, captured: `on${n}Capture` } }])),
  get: (n: string) => ({ uiViewClassName: n, validAttributes: { testID: true }, bubblingEventTypes: {}, directEventTypes: {} }),
}));
jest.mock("react-native/Libraries/NativeComponent/NativeComponentRegistry", () => ({
  get: (n: string) => n, getWithFallback_DEPRECATED: (n: string) => n, setRuntimeConfigProvider: () => undefined, unstable_hasStaticViewConfig: () => true,
}));
jest.mock("react-native/Libraries/ReactNative/requireNativeComponent", () => ({ __esModule: true, default: (n: string) => n }));
jest.mock("react-native/Libraries/Components/View/View", () => jest.requireActual("react-native/Libraries/Components/View/View"));
jest.mock("react-native/Libraries/Components/View/ViewNativeComponent", () => jest.requireActual("react-native/Libraries/Components/View/ViewNativeComponent"));

type Node = { props: { testID?: string }; children: unknown[] };
type Finger = { identifier: number; target: number; pageX: number; pageY: number; timestamp: number };
type Payload = Finger & { touches: Finger[]; changedTouches: Finger[]; targetTouches: Finger[] };

const handles: Record<string, unknown> = {};
let dispatch: (target: unknown, type: string, payload: Payload) => void;
const clone = (n: Node, props: object = {}): Node => ({ children: [], props: { ...n.props, ...props } });
(globalThis as { nativeFabricUIManager?: object }).nativeFabricUIManager = {
  createNode: (_tag: number, _name: string, _root: number, props: Node["props"] | null, handle: unknown): Node => {
    if (props?.testID) handles[props.testID] = handle;
    return { props: { ...props }, children: [] };
  },
  cloneNode: (n: Node) => clone(n), cloneNodeWithNewChildren: (n: Node) => clone(n), cloneNodeWithNewProps: clone, cloneNodeWithNewChildrenAndProps: clone,
  createChildSet: () => [], appendChild: (a: Node, b: unknown) => (a.children.push(b), a), appendChildToSet: (s: unknown[], b: unknown) => void s.push(b),
  completeRoot: () => undefined, setIsJSResponder: () => undefined,
  registerEventHandler: (f: typeof dispatch) => { dispatch = f; },
  unstable_DefaultEventPriority: 32, unstable_getCurrentEventPriority: () => 32,
};

/** Ayar, React Native yüklenmeden önce verilir (telefonda sırayı `metro.config.js` kurar) → hepsi temiz kayıtta bu sırayla yüklenir. */
async function draw(kind: "Pressable" | "TouchableOpacity") {
  jest.resetModules();
  require("@/touchDispatch");
  const { createElement: h } = require("react") as typeof import("react");
  const RN = require("react-native") as typeof import("react-native");
  const Fabric = jest.requireActual("react-native/Libraries/Renderer/implementations/ReactFabric-dev") as { render: (e: unknown, root: number, cb: null, concurrent: boolean) => void };
  const calls: string[] = [];
  const Control = RN[kind] as typeof RN.Pressable;
  Fabric.render(h(RN.View, null,
    h(RN.View, { testID: "zemin" }),
    h(Control, { testID: "baslat", onPress: () => void calls.push("başlat") }),
    h(Control, { testID: "dur", onPress: () => void calls.push("dur") })), 11, null, true);
  await new Promise((r) => setTimeout(r, 30));
  let now = 1000;
  const down: Finger[] = [];
  const send = (type: string, at: string, f: Finger) => dispatch(handles[at], type, { ...f, touches: [...down], changedTouches: [f], targetTouches: [] });
  return {
    calls,
    press: (id: number, at: string) => {
      const f = { identifier: id, target: 100 + id, pageX: 10, pageY: 10, timestamp: (now += 200) };
      down.push(f);
      send("topTouchStart", at, f);
    },
    lift: (id: number, at: string) => {
      const [f] = down.splice(down.findIndex((x) => x.identifier === id), 1);
      send("topTouchEnd", at, { ...f, timestamp: (now += 80) });
    },
  };
}

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; });

describe.each(["Pressable", "TouchableOpacity"] as const)("%s", (kind) => {
  it("KRİTİK: avuç ekrandayken durdurma, basan parmak kalkar kalkmaz ve bir kez gelir", async () => {
    const s = await draw(kind);
    s.press(0, "zemin");
    s.press(1, "dur");
    expect(s.calls).toEqual([]);
    s.lift(1, "dur");
    expect(s.calls).toEqual(["dur"]);
    s.lift(0, "zemin");
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK: durdurmaya basan parmaktan sonra başka parmak değse de durdurma beklemez", async () => {
    const s = await draw(kind);
    s.press(0, "dur");
    s.press(1, "zemin");
    s.lift(0, "dur");
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK SIRA: avuç ekrandayken Başlat, sonra durdurma → Başlat durdurmadan sonra GELMEZ", async () => {
    const s = await draw(kind);
    s.press(0, "zemin");
    s.press(1, "baslat");
    s.lift(1, "baslat");
    s.press(1, "dur");
    s.lift(1, "dur");
    s.lift(0, "zemin");
    expect(s.calls).toEqual(["başlat", "dur"]);
  });

  it("KARŞIT: tek parmakla basış da bir kez gelir", async () => {
    const s = await draw(kind);
    s.press(0, "dur");
    s.lift(0, "dur");
    expect(s.calls).toEqual(["dur"]);
  });
});
