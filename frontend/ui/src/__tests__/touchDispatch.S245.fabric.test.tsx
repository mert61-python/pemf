// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (Expo 58) · HASTA GÜVENLİĞİ: ekranda başka parmak dururken basış, basan parmak kalkar kalkmaz sayılır (gerçek çizici: `fabricTouch.helper`).
 * React Native yükseltilince bu dosya kırmızıysa `touchDispatch.native.ts` artık işe yaramıyordur: ACİL DURDUR gecikir.
 */
import { draw, type Control } from "./fabricTouch.helper";

const LAYOUT = { zemin: [0, 0, 400, 800], baslat: [0, 100, 200, 48], dur: [0, 500, 200, 48] } as Record<string, [number, number, number, number]>;

describe.each(["Pressable", "TouchableOpacity"] as const)("%s", (kind) => {
  async function screen() {
    const calls: string[] = [];
    const s = await draw("ios", LAYOUT, (rn, h) => {
      const C = rn[kind] as Control;
      return h(rn.View, null, h(rn.View, { testID: "zemin" }),
        h(C, { testID: "baslat", onPress: () => void calls.push("başlat") }), h(C, { testID: "dur", onPress: () => void calls.push("dur") }));
    });
    return { ...s, calls };
  }

  it("KRİTİK: avuç ekrandayken durdurma, basan parmak kalkar kalkmaz ve bir kez gelir", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    expect(s.calls).toEqual([]);
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK: durdurmaya basan parmaktan sonra başka parmak değse de durdurma beklemez", async () => {
    const s = await screen();
    s.press(0, "dur");
    s.press(1, "zemin");
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK SIRA: avuç ekrandayken Başlat, sonra durdurma → Başlat durdurmadan sonra GELMEZ", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "baslat");
    s.lift(1);
    s.press(1, "dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["başlat", "dur"]);
  });

  it("KARŞIT: tek parmakla basış da bir kez gelir", async () => {
    const s = await screen();
    s.press(0, "dur");
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });
});
