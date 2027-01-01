// Author: mertaygn, cglrgrkn
/**
 * Birden çok parmakla dokunma ölçümü. GERÇEK: React Native'in telefondaki çizicisi (Fabric), kendi basış kodu ve ürünün dinleyicileri; dokunuşlar
 * çizicinin olay kapısından, sistemin gönderdiği biçimde verilir. SAHTE: yerleşim (testID → yer) ve noktadaki öğeyi bulan yerel işlev.
 * Android bütün parmakların olayını İLK parmağın öğesine yollar (`JSTouchDispatcher`), iPhone her parmağınkini kendi öğesine. Android'de etkinlik öteki
 * parmakları ayrıca söyler (`MainActivity.dispatchTouchEvent` → `otherFinger`); iki haber ayrı yoldan gelir, sıraları kesin değildir (`activityFirst`).
 * Açık pencere (`Modal`) ayrı sistem penceresidir (`windows`): yerler ve arama onun kabına göredir, her pencere yalnız kendi parmaklarını bildirir.
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import type { ComponentType, ReactElement, ReactNode } from "react";

type Rect = [number, number, number, number];
jest.mock("../../node_modules/react-native/src/private/webapis/dom/nodes/specs/NativeDOM", () => ({
  __esModule: true, default: { linkRootNode: () => ({}), measure: (n: Node, cb: Measured) => mockMeasure(n, cb) },
}));
jest.mock("react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry", () => ({
  __esModule: true, register: (n: string) => n, customDirectEventTypes: {},
  customBubblingEventTypes: Object.fromEntries(["TouchStart", "TouchEnd", "TouchCancel"].map((n) => [`top${n}`, { phasedRegistrationNames: { bubbled: `on${n}`, captured: `on${n}Capture` } }])),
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
type Measured = (x: number, y: number, w: number, h: number, pageX: number, pageY: number) => void;
export type RN = typeof import("react-native");
/** `Modal`ın yerel adı, React Native'in kendi tanımından: elle yazılan eski ad («RCT»li) telefondaki hatayı gizledi (GB-14). */
export const MODAL_HOST = /codegenNativeComponent<\w+>\(\s*'(\w+)'/.exec(readFileSync(
  join(dirname(require.resolve("react-native/package.json")), "src/private/components/modal/specs/RCTModalHostViewNativeComponent.js"), "utf8"))![1] as never;
export type Pressed = { onPress?: () => void; testID?: string; children?: unknown };

let rects: Record<string, Rect> = {};
let handles: Record<string, unknown> = {};
let owners: Record<string, string> = {};
let dispatch: (target: unknown, type: string, payload: Payload) => void;
const mockMeasure = (n: Node, cb: Measured) => {
  const [x, y, w, h] = rects[n.props.testID ?? ""] ?? [0, 0, 0, 0];
  cb(0, 0, w, h, x, y);
};
const ROOT = "kok";
const ownerOf = (id: string) => owners[id] ?? ROOT;
/** Üstteki öğe listede SONRA gelir. */
const topmost = (owner: string, x: number, y: number) => Object.keys(rects).reverse().find((id) => {
  if (ownerOf(id) !== owner) return false;
  const [l, t, w, h] = rects[id];
  return x >= l && x <= l + w && y >= t && y <= t + h;
});
const clone = (n: Node, props: object = {}): Node => ({ children: [], props: { ...n.props, ...props } });
export const fabric = {
  createNode: (_tag: number, _name: string, _root: number, props: Node["props"] | null, handle: unknown): Node => {
    if (props?.testID) handles[props.testID] = handle;
    return { props: { ...props }, children: [] };
  },
  cloneNode: (n: Node) => clone(n), cloneNodeWithNewChildren: (n: Node) => clone(n), cloneNodeWithNewProps: clone, cloneNodeWithNewChildrenAndProps: clone,
  createChildSet: () => [], appendChild: (a: Node, b: unknown) => (a.children.push(b), a), appendChildToSet: (s: unknown[], b: unknown) => void s.push(b),
  completeRoot: () => undefined, setIsJSResponder: () => undefined,
  /** Yerel işlev verilen düğümün İÇİNDE arar: ekranın kökü ya da pencerenin kabı verilmezse sonuç yanlış olur. */
  findNodeAtPoint: (n: Node, x: number, y: number, cb: (hit: unknown) => void) => {
    const owner = n.props.testID ?? "";
    cb([ROOT, ...Object.values(owners)].includes(owner) ? handles[topmost(owner, x, y) ?? ""] ?? null : null);
  },
  registerEventHandler: (f: typeof dispatch) => { dispatch = f; },
  unstable_DefaultEventPriority: 32, unstable_getCurrentEventPriority: () => 32,
};

/**
 * `layout`: testID → [sol, üst, en, boy], üstte olan sonda. `windows`: açık penceredeki öğe → pencerenin kabı (yazılmayan ekrandadır).
 * Ayar, React Native yüklenmeden önce verilir (telefonda sırayı `metro.config.js` kurar).
 */
export async function draw(os: "android" | "ios", layout: Record<string, Rect>, screen: (rn: RN, h: typeof import("react").createElement) => ReactElement, activityFirst = true, windows: Record<string, string> = {}) {
  jest.resetModules();
  (globalThis as { nativeFabricUIManager?: object }).nativeFabricUIManager = fabric;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  rects = layout;
  handles = {};
  owners = windows;
  require("@/touchDispatch");
  const { createElement, useEffect } = require("react") as typeof import("react");
  const rn = require("react-native") as RN;
  rn.Platform.OS = os;
  const Fabric = jest.requireActual("react-native/Libraries/Renderer/implementations/ReactFabric-dev") as { render: (e: unknown, root: number, cb: null, concurrent: boolean) => void };
  const App = screen(rn, createElement);
  /** Etkisi içindekilerden SONRA koşar: o an düğmeler kaydolmuştur (süreye bağlı bekleme yüklü makinede yetmiyordu). */
  const Drawn = ({ done, children }: { done: () => void; children?: ReactNode }) => {
    useEffect(done);
    return children;
  };
  const render = (e: ReactElement) => new Promise<void>((done) => Fabric.render(createElement(Drawn, { done }, e), 11, null, true));
  await render(App);
  let now = 1000;
  const gestures: Record<string, { first: string; id: number; scrolling: boolean }> = {}; // her pencerenin kendi hareketi
  const down: (Finger & { own: string })[] = [];
  const peers = (own: string) => down.filter((x) => ownerOf(x.own) === ownerOf(own));
  let late: (() => void)[] | null = null;
  const centre = (id: string): [number, number] => [rects[id][0] + rects[id][2] / 2, rects[id][1] + rects[id][3] / 2];
  const send = (type: string, f: Finger & { own: string }, isDown: boolean) => {
    const touches = peers(f.own);
    const { first, id: gesture, scrolling } = gestures[ownerOf(f.own)];
    const tell = () => {
      if (os === "android" && (!isDown || touches.length > 1)) rn.DeviceEventEmitter.emit("otherFinger", { gesture, id: f.identifier, at: f.timestamp, x: f.pageX, y: f.pageY, down: isDown });
    };
    const report = () => {
      if (os === "ios" || !scrolling) dispatch(handles[os === "android" ? first : f.own], type, { ...f, touches, changedTouches: [f], targetTouches: [] });
    };
    const [soon, after] = activityFirst ? [tell, report] : [report, tell];
    soon();
    if (late) late.push(after);
    else after();
  };
  /** Android bütün parmakları birden iptal eder; iPhone tek parmağı da edebilir (`id`). */
  const cancel = (id?: number) => {
    const gone = id === undefined ? [...down] : down.filter((x) => x.identifier === id);
    const touches = down.filter((x) => !gone.includes(x));
    const report = () => dispatch(handles[os === "android" ? gestures[ownerOf(gone[0].own)].first : gone[0].own], "topTouchCancel", { ...gone[0], touches, changedTouches: gone, targetTouches: [] });
    if (late && activityFirst) late.push(report);
    else report();
    return gone;
  };
  /** `at`: basılan yer; `own`: iPhone'da parmağın öğesi (örtü ya da pencere altındaki yere basılıyorsa farklıdır). */
  const press = (id: number, at: string, own = at) => {
    const [pageX, pageY] = centre(at);
    const f = { identifier: id, target: 100 + id, pageX, pageY, timestamp: (now += 200), own };
    if (peers(own).length === 0) gestures[ownerOf(own)] = { first: own, id: now, scrolling: false };
    down.push(f);
    send("topTouchStart", f, true);
  };
  /** `at`: parmak başka yerde kalkıyorsa orası; `by`: indiği yerden ne kadar oynadığı (dp). */
  const lift = (id: number, at?: string, by: readonly [number, number] = [0, 0]) => {
    const [f] = down.splice(down.findIndex((x) => x.identifier === id), 1);
    const [x, y] = at ? centre(at) : [f.pageX, f.pageY];
    send("topTouchEnd", { ...f, pageX: x + by[0], pageY: y + by[1], timestamp: (now += 80) }, false);
  };
  /** Parmaklar basılıyken sayfa kaymaya başladı: Android'de React Native hepsini iptal eder, hareket bitene dek hiçbir parmağı bildirmez. */
  const scroll = () => {
    if (os === "android") cancel();
    for (const g of Object.values(gestures)) g.scrolling = true;
  };
  return {
    render,
    press,
    lift,
    scroll,
    /** Bir ekran karesinde olanlar: iki yoldan önce gelenin haberlerinin hepsi, ötekininkilerden önce işlenir. */
    inOneFrame: (what: () => void) => {
      const queue: (() => void)[] = [];
      late = queue;
      what();
      late = null;
      queue.forEach((f) => f());
    },
    /** Sistem hareketi elinden aldı (bildirim perdesi, avuç). */
    cancel: (id?: number) => cancel(id).forEach((f) => void down.splice(down.indexOf(f), 1)),
    /** Hareketin bitişi hiç bildirilmedi. */
    lose: () => void down.splice(0),
  };
}
export type Control = ComponentType<Pressed>;
