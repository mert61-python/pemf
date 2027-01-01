// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Q-2: iki parmakla kaydırırken parmağın altındaki durdurma düğmesi sayfayla birlikte gider; parmak onun üstünde kalkınca basış sayılmaz.
 * Tek parmakta aynı hareketi React Native zaten iptal eder. HASTA GÜVENLİĞİ karşıtları: yalnız parmağın ya da yalnız sayfanın oynaması yetmez, yeri
 * okunamayan düğme durdurur. Gerçek çizici ve ürünün kendi kancası (`fabricTouch.helper`).
 */
import { draw, type Control } from "@/__tests__/fabricTouch.helper";

type Rect = [number, number, number, number];

afterEach(() => jest.dontMock("@/components/ui/coastingStopTap"));

describe.each([["android", true], ["android", false], ["ios", true]] as const)("%s · etkinliğin haberi önce: %s", (os, activityFirst) => {
  async function screen() {
    const calls: string[] = [];
    let view!: (stops: boolean) => React.ReactElement;
    const layout: Record<string, Rect> = { zemin: [0, 0, 400, 800], "kart-dur": [0, 500, 400, 100], "sabit-dur": [0, 0, 400, 100] };
    const blind = { on: false };
    // Düğme noktada bulunur ama yeri ayrıca okunamaz.
    jest.doMock("@/components/ui/coastingStopTap", () => {
      const real = jest.requireActual<typeof import("@/components/ui/coastingStopTap")>("@/components/ui/coastingStopTap");
      return { ...real, placeOf: (t: Parameters<typeof real.placeOf>[0]) => (blind.on ? null : real.placeOf(t)) };
    });
    const s = await draw(os, layout, (rn, h) => {
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { createSecondFingerStop } = require("@/components/ui/secondFingerStop") as typeof import("@/components/ui/secondFingerStop");
      const C = rn.TouchableOpacity as unknown as Control;
      const root = createSecondFingerStop();
      const Card = ({ stops }: { stops: boolean }) => h(C, { testID: "kart-dur", ...useStopPress(() => void calls.push("kart"), stops) });
      const Fixed = () => h(C, { testID: "sabit-dur", ...useStopPress(() => void calls.push("sabit")) });
      view = (stops) => h(rn.View, { testID: "kok", ...root }, h(rn.View, { testID: "zemin" }), h(Card, { stops }), h(Fixed));
      return view(true);
    }, activityFirst);
    return {
      ...s, calls, blind,
      /** Sayfa `dy` kadar kaydı; sabit düğme yerinde kalır. */
      page: (dy: number) => { layout["kart-dur"] = [0, 500 + dy, 400, 100]; },
      /** Düğme ekranda ama çizici yerini sıfır veriyor. */
      hide: () => { layout["kart-dur"] = [0, 0, 0, 0]; },
      toStart: () => s.render(view(false)),
    };
  }

  it.each([["KARŞIT: tek parmak", 0], ["iki parmak", 1]] as const)("%s sayfayı kaydırıp düğmenin üstünde kalkınca durdurmaz", async (_ad, finger) => {
    const s = await screen();
    if (finger) s.press(0, "zemin");
    s.press(finger, "kart-dur");
    if (os === "android" || finger) s.scroll();
    else s.cancel();
    s.page(-300); // parmak düğmeyle birlikte gitti
    if (os === "android" || finger) s.lift(finger, "kart-dur");
    if (finger) s.lift(0);
    expect(s.calls).toEqual([]);
  });

  it.each([[25, 0], [24, 1]] as const)("sınır: parmak ve düğme birlikte %i dp giderse basış sayısı %i", async (dy, presses) => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "kart-dur");
    s.page(-dy);
    s.lift(1, undefined, [0, -dy]);
    s.lift(0);
    expect(s.calls).toHaveLength(presses);
  });

  it.each([false, true])("KRİTİK: duran sayfada 40 dp titreyen parmak durdurur (sayfa kayıyor sanılıyor: %s)", async (scrolling) => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "kart-dur");
    if (scrolling) s.scroll();
    s.lift(1, undefined, [40, 5]);
    s.lift(0);
    expect(s.calls).toEqual(["kart"]);
  });

  it("KRİTİK: sayfa parmağın altında kaysa da kıpırdamayan parmak durdurur", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "kart-dur");
    s.scroll();
    s.page(-40);
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["kart"]);
  });

  it("KRİTİK: sayfa ne kadar kayarsa kaysın sabit ACİL DURDUR titreyen parmakla da durdurur", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "sabit-dur");
    s.scroll();
    s.page(-300);
    s.lift(1, undefined, [30, -40]);
    s.lift(0);
    expect(s.calls).toEqual(["sabit"]);
  });

  it.each(["inerken", "kalkarken"])("KRİTİK: düğmenin yeri %s okunamazsa durdurur", async (when) => {
    const s = await screen();
    s.press(0, "zemin");
    s.blind.on = when === "inerken";
    s.press(1, "kart-dur");
    s.blind.on = when === "kalkarken";
    s.page(-40);
    s.lift(1, undefined, [0, -40]);
    s.lift(0);
    expect(s.calls).toEqual(["kart"]);
  });

  it.each([["durdurma düğmesiyse durdurur", false, ["kart"]], ["KARŞIT: bu arada «Başlat»a döndüyse BAŞLATMAZ", true, []]] as const)("KRİTİK: yeri sıfır gelen düğme %s", async (_ad, toStart, expected) => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "kart-dur");
    s.hide();
    if (toStart) await s.toStart();
    s.lift(1, "zemin");
    s.lift(0);
    expect(s.calls).toEqual(expected);
  });
});
