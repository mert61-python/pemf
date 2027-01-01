// Author: mertaygn, cglrgrkn
/**
 * YT-20 · HASTA GÜVENLİĞİ, telefon uygulaması: pencere açıkken arkada GÖRÜNEN ACİL DURDUR'a ilk basış durdurur (eskiden yalnız pencere kapanıyordu).
 * Perde saydamdır, kart doludur: kartın içine basış arkadaki düğmeye gitmez. Perdeye basışta yalnız ACİL DURDUR aranır, «Başlat» ve «Durdur» asla
 * çalışmaz. Kapanmakta olan pencere de basışı yutmaz; onu kapatan çift basışın ikincisi sayılmaz. Gerçek çizici (`fabricTouch.helper`), gerçek
 * `TapGuardLayer` ve `useStopPress`.
 * GB-14 (gerçek telefon, T24): `findNodeAtPoint` çizim ağacını sondan başa gezer, açık pencere de o ağaçtadır → kökten bakınca isabet hep pencereydi;
 * pencerenin yerel adı da RN 0.88'de `ModalHostView`dur (eski ad aranıyor, perde «kart» sayılıyordu; ad artık RN'in tanımından okunur). Sahte çizici burada ikisini de gerçeği gibi yapar.
 * YT-27 (gerçek telefon, T24 «kapanırken»): parmak inmişken pencere sökülürse React Native kalkışı hiç bildirmez; basış o anda tamamlanır.
 */
import { draw, fabric, MODAL_HOST, type Control } from "@/__tests__/fabricTouch.helper";
import "@/components/ui/TapGuardLayer"; // dosyalar ilk testin süresi işlemeden derlensin

type Rect = [number, number, number, number];
const LAYOUT: Record<string, Rect> = {
  kok: [0, 0, 400, 800], alan: [0, 0, 400, 800], zemin: [0, 0, 400, 800], baslat: [0, 100, 400, 60], durdur: [0, 200, 400, 60], acil: [0, 300, 400, 60],
  pencere: [0, 0, 400, 800], perde: [0, 0, 400, 800], kart: [0, 280, 400, 400], "kart-dugme": [0, 300, 400, 60],
};

interface ShadowNode { props: { testID?: string; pointerEvents?: string }; children: ShadowNode[] }
type Callback = (...n: number[]) => void;
/** Kaydırılmış alanın içindekilerin ebeveyn başlangıcı; yazılmayan öğe ekranın sol üstüne göredir. */
let origins: Record<string, [number, number]> = {};
let rects: Record<string, Rect> = LAYOUT;
const handles: Record<string, unknown> = {};
const originOf = (n: ShadowNode) => origins[n.props.testID ?? ""] ?? [0, 0];
/** `LayoutableShadowNode::findNodeAtPoint`: önce sondaki çocuk, sonra kendisi; kırpan alanın dışındaki nokta içine inmez. */
const under = (n: ShadowNode, x: number, y: number): string | undefined => {
  const id = n.props.testID ?? "";
  const [l, t, w, h] = rects[id] ?? [0, 0, 0, 0];
  const inside = id in rects && x >= l && x <= l + w && y >= t && y <= t + h;
  if (n.props.pointerEvents === "none" || (id === "alan" && !inside)) return undefined;
  for (const child of n.props.pointerEvents === "box-only" ? [] : [...n.children].reverse()) {
    const hit = under(child, x, y);
    if (hit) return hit;
  }
  return inside ? id : undefined;
};
const createNode = fabric.createNode;
Object.assign(fabric, {
  createNode: (...a: Parameters<typeof createNode>) => {
    const id = (a[3] as ShadowNode["props"] | null)?.testID;
    if (id) handles[id] = a[4];
    return createNode(...a);
  },
  measure: (n: ShadowNode, cb: Callback) => {
    const [l, t, w, h] = rects[n.props.testID ?? ""] ?? [0, 0, 0, 0];
    const [ox, oy] = originOf(n);
    cb(l - ox, t - oy, w, h, l, t);
  },
  findNodeAtPoint: (n: ShadowNode, x: number, y: number, cb: (hit: unknown) => void) => {
    const [ox, oy] = originOf(n);
    cb(handles[under(n, x + ox, y + oy) ?? ""] ?? null);
  },
});
beforeEach(() => { origins = {}; rects = LAYOUT; });

const WINDOW = Object.fromEntries(["pencere", "perde", "kart", "kart-dugme"].map((id) => [id, "pencere"]));

describe.each(["android", "ios"] as const)("%s", (os) => {
  async function screen({ scrim, modal = "transparent", windowFirst = false, over, inWindow = false, layout = LAYOUT }: {
    scrim?: string; modal?: string; windowFirst?: boolean; over?: string; inWindow?: boolean; layout?: Record<string, Rect>;
  } = {}) {
    rects = layout;
    const calls: string[] = [];
    let view!: (closing: boolean, open?: boolean) => React.ReactElement;
    const s = await draw(os, layout, (rn, h) => {
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { TapGuardLayer } = require("@/components/ui/TapGuardLayer") as typeof import("@/components/ui/TapGuardLayer");
      const C = rn.TouchableOpacity as unknown as Control;
      const V = rn.View as unknown as React.ComponentType<{ testID?: string; style?: object; children?: React.ReactNode }>;
      const Stop = ({ id, emergency }: { id: string; emergency: boolean }) => h(C, { testID: id, ...useStopPress(() => void calls.push(id), true, undefined, emergency) });
      const button = (id: string) => h(C, { testID: id, onPress: () => void calls.push(id) });
      view = (closing, open = true) => {
        const page = h(V, { testID: "alan" }, h(V, { testID: "zemin" }), button("baslat"), h(Stop, { id: "durdur", emergency: false }), inWindow ? null : h(Stop, { id: "acil", emergency: true }),
          over ? h(V, { testID: over }) : null);
        const window = h(MODAL_HOST, null, h(V, { testID: "pencere", style: { backgroundColor: modal } }, inWindow ? h(Stop, { id: "acil", emergency: true }) : null, h(TapGuardLayer, { closing, children:
          h(V, { testID: "perde", style: [{ flex: 1 }, scrim ? { backgroundColor: scrim } : null] }, h(V, { testID: "kart", style: { backgroundColor: "#0D2626" } }, button("kart-dugme"))) })));
        // Sayfanın zemini doludur: pencerenin sınırı bulunamazsa perde «kart» sayılır.
        const shown = open ? window : null;
        return h(V, { testID: "kok", style: { backgroundColor: "#071819" } }, ...(windowFirst ? [shown, page] : [page, shown]));
      };
      return view(false);
    }, true, WINDOW);
    /** Parmak `at`in ortasına, pencerenin `on` öğesine iner ve kalkar. */
    const tap = (at: string, on: string, by?: readonly [number, number]) => { s.press(0, at, on); s.lift(0, undefined, by); };
    return { ...s, calls, tap, close: () => s.render(view(true)), remove: () => s.render(view(false, false)) };
  }

  it.each([undefined, "rgba(2,10,11,0.72)"])("KRİTİK: perdeye (%s) basış arkada görünen ACİL DURDUR'a aynı basışta gider, bir kez", async (scrim) => {
    const s = await screen({ scrim });
    s.tap("acil", "perde");
    expect(s.calls).toEqual(["acil"]);
  });

  it("KRİTİK: «Başlat» ve «Durdur» bu yoldan çalışmaz; kartın içine basış yalnız kartın düğmesidir; kaydırma ve ikinci parmak basış değildir", async () => {
    const s = await screen();
    s.tap("baslat", "perde");
    s.tap("durdur", "perde");
    s.tap("acil", "kart");
    s.tap("acil", "perde", [60, 0]); // parmak kaydı ama hâlâ düğmenin üstünde
    expect(s.calls).toEqual([]);
    s.tap("acil", "kart-dugme");
    expect(s.calls).toEqual(["kart-dugme"]);
    s.press(0, "zemin", "perde");
    s.press(1, "acil", "perde");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["kart-dugme"]);
  });

  it.each([false, true])("KRİTİK (GB-14): pencere ağaçta düğmeden önce (%s) ya da sonra gelsin, ilk basış durdurur", async (windowFirst) => {
    const s = await screen({ windowFirst });
    s.tap("acil", "perde");
    expect(s.calls).toEqual(["acil"]);
  });

  it("KRİTİK (GB-14): kaydırılmış sayfada nokta düğmenin yerine göre aranır", async () => {
    origins = { alan: [0, -500], acil: [0, -900] };
    const s = await screen();
    s.tap("acil", "perde");
    expect(s.calls).toEqual(["acil"]);
  });

  it("KARŞIT (GB-14): düğme sayfada başka bir öğenin altında ya da kaydırma alanının dışındaysa basılmaz", async () => {
    const covered = await screen({ over: "ortu", layout: { ...LAYOUT, ortu: [0, 280, 400, 100] } });
    covered.tap("acil", "perde");
    const clipped = await screen({ layout: { ...LAYOUT, alan: [0, 400, 400, 400] } });
    clipped.tap("acil", "perde");
    expect([covered.calls, clipped.calls]).toEqual([[], []]);
  });

  it("KRİTİK (GB-15): aranan ACİL DURDUR pencerenin KENDİ içinde örtülüyse arama biter; aynı yere dönüp uygulamayı dondurmaz", async () => {
    const s = await screen({ inWindow: true });
    const find = jest.spyOn(fabric, "findNodeAtPoint");
    const real = find.getMockImplementation()!;
    find.mockImplementation((...a) => {
      if (find.mock.calls.length > 20) throw new Error("arama bitmiyor");
      real(...a);
    });
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    s.tap("acil", "perde");
    expect([s.calls, warn.mock.calls]).toEqual([[], []]);
    expect(find.mock.calls.length).toBeGreaterThan(1);
    warn.mockRestore();
    find.mockRestore();
  });

  it("KARŞIT: arkadaki sayfa okunamazsa hata fırlatılmaz, basılmaz; nedeni günlüğe düşer", async () => {
    const s = await screen();
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const find = jest.spyOn(fabric, "findNodeAtPoint").mockImplementation(() => { throw new Error("yok"); });
    s.tap("acil", "perde");
    find.mockRestore();
    expect(s.calls).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("pencerenin arkasındaki öğe okunamadı"), expect.any(Error));
    warn.mockRestore();
  });

  it("KARŞIT: dolu zeminli pencerede (tam ekran görüntü) arkadaki düğme görünmez, basılmaz", async () => {
    const s = await screen({ modal: "white" });
    s.tap("acil", "perde");
    expect(s.calls).toEqual([]);
  });

  it("KRİTİK: pencere kapanırken de durdurur; pencereyi kapatan çift basışın ikincisi durdurmaz", async () => {
    const s = await screen();
    s.tap("kart-dugme", "kart-dugme");
    await s.close();
    s.tap("acil", "perde"); // kapatan düğmeyle aynı yer
    expect(s.calls).toEqual(["kart-dugme"]);
    const t = await screen();
    t.tap("zemin", "perde");
    await t.close();
    t.tap("acil", "perde");
    expect(t.calls).toEqual(["acil"]);
    const v = await screen();
    v.tap("acil", "perde"); // perdeye basıp kapatan kişi aynı yere yeniden basarsa o da durdurur
    await v.close();
    v.tap("acil", "perde");
    expect(v.calls).toEqual(["acil", "acil"]);
  });

  describe("pencere parmak kalkmadan sökülür (YT-27)", () => {
    let now: jest.SpyInstance;
    beforeEach(() => { now = jest.spyOn(Date, "now").mockReturnValue(1_800_000_000_000); });
    afterEach(() => now.mockRestore());

    it.each([false, true])("KRİTİK: arkada görünen ACİL DURDUR'a inen parmak durdurur, bir kez (pencere kapanırken: %s)", async (closing) => {
      const s = await screen();
      if (closing) await s.close();
      s.press(0, "acil", "perde");
      expect(s.calls).toEqual([]);
      await s.remove();
      expect(s.calls).toEqual(["acil"]);
      s.lift(0);
      expect(s.calls).toEqual(["acil"]);
    });

    it("KRİTİK: pencerenin kendi ACİL DURDUR'una inen parmak durdurur, bir kez; kalkmış basış sökülürken yinelenmez", async () => {
      const s = await screen({ inWindow: true });
      s.press(0, "acil");
      await s.remove();
      s.lift(0);
      expect(s.calls).toEqual(["acil"]);
      const t = await screen({ inWindow: true });
      t.tap("acil", "acil");
      await t.remove();
      expect(t.calls).toEqual(["acil"]);
    });

    it("KARŞIT: karta inen, sistemin aldığı, kalkmış ya da kalkışı bildirilmemiş eski dokunuş durdurmaz", async () => {
      const gone = async (inWindow: boolean, touch: (s: Awaited<ReturnType<typeof screen>>) => void) => {
        now.mockReturnValue(1_800_000_000_000);
        const s = await screen({ inWindow });
        touch(s);
        await s.remove();
        return s.calls;
      };
      expect(await gone(false, (s) => s.press(0, "acil", "kart"))).toEqual([]);
      expect(await gone(false, (s) => s.tap("zemin", "perde"))).toEqual([]);
      for (const inWindow of [false, true]) {
        const on = inWindow ? "acil" : "perde";
        expect(await gone(inWindow, (s) => { s.press(0, "acil", on); s.cancel(); })).toEqual([]);
        expect(await gone(inWindow, (s) => { s.press(0, "acil", on); now.mockReturnValue(1_800_000_000_500); })).toEqual([]);
      }
    });
  });

  it("KARŞIT: çizim ağacı okunamazsa kart sayılır, arkadakine basılmaz ve uyarı günlüğe düşer", async () => {
    const s = await screen();
    const { createWindowTap } = require("@/components/ui/stopBehindWindow") as typeof import("@/components/ui/stopBehindWindow");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const tap = createWindowTap();
    const e = { target: null, nativeEvent: { touches: [{}], pageX: 200, pageY: 330 } } as never;
    tap.start(e, false);
    tap.end(e, false);
    expect(s.calls).toEqual([]);
    expect(warn).toHaveBeenCalled();
    // Dokunulan öğe hiçbir pencerenin içinde değilse de (yerel ad yine değişirse) günlüğe düşer.
    warn.mockClear();
    const page = { ...(e as object), target: { __internalInstanceHandle: { type: "RCTView", return: null, alternate: null, stateNode: null } } } as never;
    tap.start(page, false);
    tap.end(page, false);
    expect([s.calls, warn.mock.calls.length]).toEqual([[], 2]);
    warn.mockRestore();
  });
});
