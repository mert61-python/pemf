// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Q-1 · HASTA GÜVENLİĞİ: sabit ACİL DURDUR'un altına kayan sayfanın bir durdurma düğmesi denk gelince de İKİNCİ parmak durdurur.
 * Kayan sayfadaki düğmenin yeri kırpılmadan ölçülür (`measure`): görünmese de sabit düğmeyle aynı noktayı kaplar. «Manuel» sekmesi açıkken Seans
 * ekranına dönülünce sayfadaki «Durdur»lar ekranın ACİL DURDUR'undan ÖNCE kaydolur (çocuğun etkisi önce koşar). Gerçek çizici ve ürünün kendi kancası (`fabricTouch.helper`).
 */
import { draw, type Control } from "@/__tests__/fabricTouch.helper";

type Rect = [number, number, number, number];
/** Üstte olan sonda: sabit düğme, altına kaymış sayfa düğmesini örter. */
const LAYOUT: Record<string, Rect> = { zemin: [0, 0, 400, 800], "sayfa-dur": [0, 100, 400, 52], "sabit-dur": [0, 90, 400, 60] };

describe.each([["android", true], ["android", false], ["ios", true]] as const)("%s · etkinliğin haberi önce: %s", (os, activityFirst) => {
  async function screen(layout = LAYOUT) {
    const calls: string[] = [];
    const s = await draw(os, layout, (rn, h) => {
      const { useRef } = require("react") as typeof import("react");
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { createSecondFingerStop } = require("@/components/ui/secondFingerStop") as typeof import("@/components/ui/secondFingerStop");
      const C = rn.TouchableOpacity as unknown as Control;
      const PageStop = () => h(C, { testID: "sayfa-dur", ...useStopPress(() => void calls.push("sayfa")) });
      /** Seans ekranı: kendi ACİL DURDUR'u kaydırılan alanın üstünde, «Durdur» alanın içinde. */
      const Screen = () => {
        const own = useRef(null);
        const press = useStopPress(() => void calls.push("sabit"), true, own);
        return h(rn.View, null, h(C, { testID: "sabit-dur", ref: own, ...press } as never), h(rn.View, { testID: "zemin" }), h(PageStop));
      };
      return h(rn.View, { testID: "kok", ...createSecondFingerStop() }, h(Screen));
    }, activityFirst);
    return { ...s, calls };
  }

  it("KARŞIT: tek parmakla basış durdurur", async () => {
    const s = await screen();
    s.press(0, "sabit-dur");
    s.lift(0);
    expect(s.calls).toEqual(["sabit"]);
  });

  it("KARŞIT: altında başka durdurma düğmesi yokken ikinci parmak durdurur", async () => {
    const s = await screen({ ...LAYOUT, "sayfa-dur": [0, 300, 400, 52] });
    s.press(0, "zemin");
    s.press(1, "sabit-dur");
    s.lift(1);
    expect(s.calls).toEqual(["sabit"]);
  });

  it.each([false, true])("KRİTİK: sayfadaki «Durdur» sabit düğmenin altına kaymışken ikinci parmak durdurur (sayfa kayıyor: %s)", async (scrolling) => {
    const s = await screen();
    s.press(0, "zemin");
    if (scrolling) s.scroll();
    s.press(1, "sabit-dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["sabit"]);
  });
});
