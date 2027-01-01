// Author: mertaygn, cglrgrkn
/**
 * YT-20 · HASTA GÜVENLİĞİ, telefon uygulaması: pencere açıkken arkada GÖRÜNEN ACİL DURDUR'a ilk basış durdurur (eskiden yalnız pencere kapanıyordu).
 * Perde saydamdır, kart doludur: kartın içine basış arkadaki düğmeye gitmez. Perdeye basışta yalnız ACİL DURDUR aranır, «Başlat» ve «Durdur» asla
 * çalışmaz. Kapanmakta olan pencere de basışı yutmaz; onu kapatan çift basışın ikincisi sayılmaz. Gerçek çizici (`fabricTouch.helper`), gerçek
 * `TapGuardLayer` ve `useStopPress`.
 */
import { draw, type Control } from "@/__tests__/fabricTouch.helper";
import "@/components/ui/TapGuardLayer"; // dosyalar ilk testin süresi işlemeden derlensin

type Rect = [number, number, number, number];
const LAYOUT: Record<string, Rect> = {
  zemin: [0, 0, 400, 800], baslat: [0, 100, 400, 60], durdur: [0, 200, 400, 60], acil: [0, 300, 400, 60],
  pencere: [0, 0, 400, 800], perde: [0, 0, 400, 800], kart: [0, 280, 400, 400], "kart-dugme": [0, 300, 400, 60],
};
const WINDOW = Object.fromEntries(["pencere", "perde", "kart", "kart-dugme"].map((id) => [id, "pencere"]));

describe.each(["android", "ios"] as const)("%s", (os) => {
  async function screen({ scrim, modal = "transparent" }: { scrim?: string; modal?: string } = {}) {
    const calls: string[] = [];
    let view!: (closing: boolean) => React.ReactElement;
    const s = await draw(os, LAYOUT, (rn, h) => {
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { TapGuardLayer } = require("@/components/ui/TapGuardLayer") as typeof import("@/components/ui/TapGuardLayer");
      const C = rn.TouchableOpacity as unknown as Control;
      const V = rn.View as unknown as React.ComponentType<{ testID?: string; style?: object; children?: React.ReactNode }>;
      const Stop = ({ id, emergency }: { id: string; emergency: boolean }) => h(C, { testID: id, ...useStopPress(() => void calls.push(id), true, undefined, emergency) });
      const button = (id: string) => h(C, { testID: id, onPress: () => void calls.push(id) });
      view = (closing) => h(V, { testID: "kok" }, h(V, { testID: "zemin" }), button("baslat"), h(Stop, { id: "durdur", emergency: false }), h(Stop, { id: "acil", emergency: true }),
        h("RCTModalHostView" as never, null, h(V, { testID: "pencere", style: { backgroundColor: modal } }, h(TapGuardLayer, { closing, children:
          h(V, { testID: "perde", style: [{ flex: 1 }, scrim ? { backgroundColor: scrim } : null] }, h(V, { testID: "kart", style: { backgroundColor: "#0D2626" } }, button("kart-dugme"))) }))));
      return view(false);
    }, true, WINDOW);
    /** Parmak `at`in ortasına, pencerenin `on` öğesine iner ve kalkar. */
    const tap = (at: string, on: string, by?: readonly [number, number]) => { s.press(0, at, on); s.lift(0, undefined, by); };
    return { ...s, calls, tap, close: () => s.render(view(true)) };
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
    warn.mockRestore();
  });
});
