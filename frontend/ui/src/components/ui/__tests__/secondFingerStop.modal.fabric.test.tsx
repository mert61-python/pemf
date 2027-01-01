// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · HASTA GÜVENLİĞİ: açık pencerenin (`Modal`) içindeki durdurma düğmesine, avuç ekrandayken İKİNCİ parmakla basmak da durdurur. Pencerenin
 * arkasında kalan düğmeye basılmaz: pencerenin yerleri ekranınkilerle çakışır (ikisi de sol üstten sayılır), ayıran yalnız penceredir.
 * Bir ekran karesinden kısa dokunuş bir kez durdurur. Gerçek çizici ve ürünün kendi kancası (`fabricTouch.helper`).
 */
import { draw, type Control } from "@/__tests__/fabricTouch.helper";

type Rect = [number, number, number, number];
const LAYOUT: Record<string, Rect> = {
  zemin: [0, 0, 400, 800], kart: [0, 400, 400, 60], "sayfa-dur": [0, 700, 400, 60], "sayfa-ust-dur": [0, 100, 400, 60],
  pencere: [0, 0, 400, 800], "pencere-zemin": [0, 0, 400, 800], "pencere-baslat": [0, 300, 400, 60], "pencere-dur": [0, 700, 400, 60],
};
const WINDOW = Object.fromEntries(["pencere", "pencere-zemin", "pencere-baslat", "pencere-dur"].map((id) => [id, "pencere"]));

describe.each([["android", true], ["android", false], ["ios", true]] as const)("%s · etkinliğin haberi önce: %s", (os, activityFirst) => {
  async function screen(open = true) {
    const calls: string[] = [];
    let view!: (shown: boolean) => React.ReactElement;
    const s = await draw(os, LAYOUT, (rn, h) => {
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { createSecondFingerStop } = require("@/components/ui/secondFingerStop") as typeof import("@/components/ui/secondFingerStop");
      const C = rn.TouchableOpacity as unknown as Control;
      const root = createSecondFingerStop();
      const Stop = ({ id }: { id: string }) => h(C, { testID: id, ...useStopPress(() => void calls.push(id)) });
      const button = (id: string) => h(C, { testID: id, onPress: () => void calls.push(id) });
      view = (shown) => h(rn.View, { testID: "kok", ...root }, h(rn.View, { testID: "zemin" }), button("kart"), h(Stop, { id: "sayfa-dur" }), h(Stop, { id: "sayfa-ust-dur" }),
        shown ? h("RCTModalHostView" as never, null, h(rn.View, { testID: "pencere" }, h(rn.View, { testID: "pencere-zemin" }), button("pencere-baslat"), h(Stop, { id: "pencere-dur" }))) : null);
      return view(open);
    }, activityFirst, WINDOW);
    return { ...s, calls, show: (shown: boolean) => s.render(view(shown)) };
  }

  it.each([false, true])("KRİTİK: avuç penceredeyken ikinci parmak pencerenin düğmesini durdurur, her basış bir kez (pencere kayıyor: %s)", async (scrolling) => {
    const s = await screen();
    s.press(0, "pencere-zemin");
    if (scrolling) s.scroll();
    for (let i = 1; i <= 2; i++) {
      s.press(1, "pencere-dur");
      s.lift(1);
      expect(s.calls).toHaveLength(i);
    }
    s.lift(0);
    expect(s.calls).toEqual(["pencere-dur", "pencere-dur"]);
  });

  it("KRİTİK: parmak penceredeki «Başlat»ın üstündeyken ikinci parmak durdurur, BAŞLATMAZ", async () => {
    const s = await screen();
    s.press(0, "pencere-baslat");
    s.press(1, "pencere-dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["pencere-dur"]);
  });

  it.each([false, true])("KARŞIT: pencerenin arkasında kalan düğmeye basılmaz (pencere kayıyor: %s)", async (scrolling) => {
    const s = await screen();
    s.press(0, "pencere-zemin");
    if (scrolling) s.scroll();
    s.press(1, "sayfa-ust-dur", "pencere-zemin");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual([]);
  });

  it.each(["zemin", "kart"])("KRİTİK: avuç, pencere açılmadan önce sayfada (%s) dururken de pencerenin düğmesi bir kez durdurur; avuç kalkınca başka basış yok", async (under) => {
    const s = await screen(false);
    s.press(0, under);
    await s.show(true);
    s.press(1, "pencere-dur");
    s.lift(1);
    expect(s.calls).toEqual(["pencere-dur"]);
    s.lift(0, "sayfa-dur");
    expect(s.calls).toEqual(["pencere-dur"]);
  });

  it.each([false, true])("KRİTİK: pencere kapandıktan sonra sayfanın düğmesi ikinci parmakla yine durdurur (sayfa kayıyor: %s)", async (scrolling) => {
    const s = await screen();
    s.press(0, "pencere-zemin");
    s.lift(0);
    await s.show(false);
    s.press(0, "zemin");
    if (scrolling) s.scroll();
    s.press(1, "sayfa-dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["sayfa-dur"]);
  });

  it("KARŞIT: tek parmakla pencerenin düğmesi bir kez durdurur", async () => {
    const s = await screen();
    s.press(0, "pencere-dur");
    s.lift(0);
    expect(s.calls).toEqual(["pencere-dur"]);
  });

  it.each(["kalktı", "iptal edildi", "bitişi hiç bildirilmedi"])("KRİTİK: sayfadaki dokunuş bitmişken (%s) penceredeki tek parmak olağan yoldan basar: düğmenin 5 dp dışında kalksa da durdurur", async (ended) => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.press(1, "kart");
    if (ended === "iptal edildi") s.cancel();
    else if (ended === "kalktı") [1, 0].forEach((id) => s.lift(id, "zemin"));
    else {
      s.lose();
      s.press(0, "zemin");
      s.lift(0);
    }
    s.calls.length = 0;
    await s.show(true);
    s.press(0, "pencere-dur");
    s.lift(0, undefined, [0, 35]);
    expect(s.calls).toEqual(["pencere-dur"]);
  });

  it("KRİTİK: durduran parmak sonra başka yere inip sayfayı kaydırınca eski basış ikinci kez gitmez", async () => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.press(1, "sayfa-dur");
    s.lift(1);
    expect(s.calls).toEqual(["sayfa-dur"]);
    s.press(1, "zemin");
    s.scroll();
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["sayfa-dur"]);
  });

  it.each(["pencere-zemin", "pencere-baslat"])("KRİTİK: bir kareden kısa ikinci dokunuş BİR kez durdurur; ardından gelen gerçek basış kaybolmaz (ilk parmak: %s)", async (under) => {
    const s = await screen();
    const flick = () => s.inOneFrame(() => {
      s.press(1, "pencere-dur");
      s.lift(1);
    });
    s.press(0, under);
    flick();
    expect(s.calls).toEqual(["pencere-dur"]);
    flick();
    s.press(1, "pencere-dur");
    s.lift(1);
    expect(s.calls).toHaveLength(3);
    s.scroll();
    s.press(1, "pencere-dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(Array(4).fill("pencere-dur"));
  });

  it("KRİTİK: sayfanın kaymaya başlaması ile ikinci parmağın kalkışı aynı kareye denk gelse de durdurma kaybolmaz, bir kez gider", async () => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.press(1, "sayfa-dur");
    s.inOneFrame(() => {
      s.scroll();
      s.lift(1);
    });
    expect(s.calls).toEqual(["sayfa-dur"]);
    s.lift(0);
    expect(s.calls).toEqual(["sayfa-dur"]);
  });

  it("KARŞIT: düğmenin dışında kalkan parmak, kaymanın başlaması aynı kareye denk gelse de basmaz", async () => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.press(1, "sayfa-dur");
    s.inOneFrame(() => {
      s.scroll();
      s.lift(1, "zemin");
    });
    s.lift(0);
    expect(s.calls).toEqual([]);
  });

  it("KRİTİK: sayfa kayarken iki parmak AYRI durdurma düğmelerindeyse ikisi de durdurur", async () => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.scroll();
    s.press(1, "sayfa-dur");
    s.press(2, "sayfa-ust-dur");
    s.lift(1);
    expect(s.calls).toEqual(["sayfa-dur"]);
    s.lift(2);
    s.lift(0);
    expect(s.calls).toEqual(["sayfa-dur", "sayfa-ust-dur"]);
  });

  it("KRİTİK: sayfa kayarken iki parmak AYNI düğmedeyse tek durdurma gider; sonraki basış kaybolmaz", async () => {
    const s = await screen(false);
    s.press(0, "zemin");
    s.scroll();
    s.press(1, "sayfa-dur");
    s.press(2, "sayfa-dur");
    s.lift(1);
    s.lift(2);
    expect(s.calls).toEqual(["sayfa-dur"]);
    s.press(2, "sayfa-dur");
    s.lift(2);
    s.lift(0);
    expect(s.calls).toEqual(["sayfa-dur", "sayfa-dur"]);
  });
});
