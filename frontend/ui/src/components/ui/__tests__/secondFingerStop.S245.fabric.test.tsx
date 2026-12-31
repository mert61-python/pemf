// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · HASTA GÜVENLİĞİ: başka parmak ya da avuç ekrandayken durdurma düğmesine İKİNCİ parmakla basmak durdurur; hiçbir şey BAŞLATMAZ.
 * Gerçek çizici ve ürünün kendi kancası (`fabricTouch.helper`). Android ikinci parmağı ilk parmağın öğesine, iPhone kendi öğesine bildirir. Android'de
 * sayfa kayarken yalnız etkinlik söyler; onun haberi React Native'inkinden önce de sonra da gelse basış BİR kezdir.
 */
import { draw, fabric, type Control } from "@/__tests__/fabricTouch.helper";

type Rect = [number, number, number, number];
const LAYOUT: Record<string, Rect> = { zemin: [0, 0, 400, 800], baslat: [0, 100, 200, 48], dur: [0, 500, 200, 48], "dur-yazi": [50, 510, 100, 28] };

describe.each([
  ["android", "Pressable", true], ["android", "Pressable", false], ["android", "TouchableOpacity", true], ["android", "TouchableOpacity", false],
  ["ios", "Pressable", true], ["ios", "TouchableOpacity", true],
] as const)("%s · %s · etkinliğin haberi önce: %s", (os, kind, activityFirst) => {
  async function screen({ cover = false, modal = false, coasting = false, scrollable = false } = {}) {
    const calls: string[] = [];
    let view!: (running: boolean, label?: number, bare?: boolean) => React.ReactElement;
    const s = await draw(os, cover ? { ...LAYOUT, ortu: [0, 490, 400, 80] } : LAYOUT, (rn, h) => {
      const C = rn[kind] as Control;
      const { useStopPress } = require("@/hooks/useStopPress") as typeof import("@/hooks/useStopPress");
      const { createSecondFingerStop } = require("@/components/ui/secondFingerStop") as typeof import("@/components/ui/secondFingerStop");
      const { createCoastingStopTap } = require("@/components/ui/coastingStopTap") as typeof import("@/components/ui/coastingStopTap");
      const root = createSecondFingerStop();
      /** Kendini hâlâ kayıyor sanan sayfa: dokunuşu kendine alır (C15). */
      const page = coasting ? { ...createCoastingStopTap(), onScrollBeginDrag: undefined, onScrollEndDrag: undefined, onStartShouldSetResponderCapture: () => true }
        : scrollable ? { onStartShouldSetResponder: () => true, onResponderTerminationRequest: () => false } : {}; // kayan sayfa dokunuşu geri vermez
      /** Seans sürerken «Dur», bitince aynı yerde «Başlat». */
      const Toggle = ({ running, label }: { running: boolean; label: number }) =>
        h(C, { testID: "dur", ...useStopPress(() => void calls.push(running ? "dur" : "başlat"), running) }, h(rn.View, { key: label, testID: "dur-yazi" }));
      const ground = h(rn.View, { testID: "zemin" });
      view = (running, label = 0, bare = false) => h(rn.View, { testID: "kok", ...root },
        modal ? h("RCTModalHostView" as never, null, ground) : bare ? null : scrollable ? h(rn.View, page, ground) : ground,
        h(C, { testID: "baslat", onPress: () => void calls.push("başlat") }), h(rn.View, page, h(Toggle, { running, label })), cover ? h(rn.View, { testID: "ortu" }) : null);
      return view(true);
    }, activityFirst);
    return { ...s, calls, running: (on: boolean, label?: number) => s.render(view(on, label)), removeGround: () => s.render(view(true, 0, true)) };
  }

  it("KRİTİK: avuç boş yerde dururken ikinci parmak durdurur; her basış bir kez, avuç kalkınca fazladan basış yok", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    expect(s.calls).toEqual([]);
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
    s.press(1, "dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["dur", "dur"]);
  });

  it("KRİTİK: bir parmak Başlat'ın üstündeyken ikinci parmakla durdurmak BAŞLATMAZ, durdurur", async () => {
    const s = await screen();
    s.press(0, "baslat");
    s.press(1, "dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK: ikinci parmak durdurma düğmesinden kayıp basılı kalsa da üçüncü parmak durdurur", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    s.press(2, "dur");
    s.lift(1, "zemin");
    s.lift(2);
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK: ilk parmak önce kalksa da durdurma kaybolmaz", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    s.lift(0);
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
  });

  it.each([[0, 1], [1, 0]])("iki parmak da durdurma düğmesinde (önce %i. kalkar): tek durdurma", async (a, b) => {
    const s = await screen();
    s.press(0, "dur");
    s.press(1, "dur");
    s.lift(a);
    expect(s.calls).toEqual(["dur"]);
    s.lift(b);
    expect(s.calls).toEqual(["dur"]);
  });

  it.each([false, true])("KARŞIT: tek parmakla basış bir kez gelir (sayfa kayıyor: %s)", async (coasting) => {
    const s = await screen({ coasting });
    s.press(0, "dur");
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  it("KRİTİK: ekran bu arada yeniden çizilse, düğmenin yazısı değişse de durdurur", async () => {
    const s = await screen();
    s.press(0, "zemin");
    for (let i = 0; i < 3; i++) {
      await s.running(true, i + 1);
      s.press(1, "dur");
      await s.running(true, i + 1);
      s.lift(1);
    }
    expect(s.calls).toEqual(["dur", "dur", "dur"]);
  });

  it("KARŞIT: bitişi bildirilmeyen hareketin izi sonraki dokunuşta basmaz", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    s.lose();
    s.press(0, "zemin");
    s.press(1, "zemin");
    s.lift(1, "dur");
    expect(s.calls).toEqual([]);
  });

  it("KARŞIT: düğmeden kayan, düğmeye dışarıdan gelen ve iptal edilen ikinci parmak basmaz", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    s.lift(1, "zemin");
    s.press(1, "zemin");
    s.lift(1, "dur");
    s.press(1, "dur");
    s.cancel();
    expect(s.calls).toEqual([]);
  });

  it("KRİTİK: parmak basılıyken düğme «Başlat»a dönerse kalkış BAŞLATMAZ", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    await s.running(false);
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual([]);
  });

  it("KARŞIT: üstü örtülü düğmeye ve açık pencerenin arkasındaki düğmeye basılmaz", async () => {
    const covered = await screen({ cover: true });
    covered.press(0, "zemin");
    covered.press(1, "dur", "ortu");
    covered.lift(1);
    expect(covered.calls).toEqual([]);
    const behind = await screen({ modal: true });
    behind.press(0, "zemin");
    behind.press(1, "dur", "zemin");
    behind.lift(1);
    expect(behind.calls).toEqual([]);
  });

  it("KRİTİK: sayfa kayarken ikinci parmak durdurur, bir kez; kaydıran parmak kalkınca fazladan basış yok", async () => {
    const s = await screen({ scrollable: true });
    s.press(0, "zemin");
    s.scroll();
    for (let i = 1; i <= 2; i++) {
      s.press(1, "dur");
      expect(s.calls).toHaveLength(i - 1);
      s.lift(1);
      expect(s.calls).toHaveLength(i);
    }
    s.lift(0);
    expect(s.calls).toEqual(["dur", "dur"]);
  });

  it("KRİTİK: sayfa, ikinci parmak düğmeye indikten SONRA kaymaya başlasa da; kaydıran parmak önce kalksa da durdurur", async () => {
    const s = await screen({ scrollable: true });
    s.press(0, "zemin");
    s.press(1, "dur");
    s.scroll();
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
    s.press(1, "dur");
    s.lift(0);
    s.lift(1);
    expect(s.calls).toEqual(["dur", "dur"]);
  });

  it("KRİTİK: ikinci parmak daha önce ekrana değmiş olsa da (bitişi bildirilmeyen harekette bile) sayfa kayarken durdurur", async () => {
    const s = await screen({ scrollable: true });
    s.press(0, "zemin");
    s.press(1, "zemin");
    s.lift(1);
    s.scroll();
    s.press(1, "dur");
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
    const lost = await screen({ scrollable: true });
    lost.press(0, "zemin");
    lost.press(1, "zemin");
    lost.lose();
    lost.press(0, "zemin");
    lost.scroll();
    lost.press(1, "dur");
    lost.lift(1);
    expect(lost.calls).toEqual(["dur"]);
  });

  it("KRİTİK: sayfa kayarken ikinci parmak hiçbir şeyi BAŞLATMAZ; düğmeden kayan ve düğmeye dışarıdan gelen parmak basmaz", async () => {
    const s = await screen({ scrollable: true });
    s.press(0, "zemin");
    s.scroll();
    s.press(1, "baslat");
    s.lift(1);
    s.press(1, "dur");
    s.lift(1, "zemin");
    s.press(1, "zemin");
    s.lift(1, "dur");
    s.press(1, "dur");
    await s.running(false);
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual([]);
  });

  it("KRİTİK: ilk parmağın öğesi ekrandan kalksa da (kapanan ileti) ikinci parmak durdurur", async () => {
    const s = await screen();
    s.press(0, "zemin");
    await s.removeGround();
    s.press(1, "dur");
    s.lift(1);
    s.lift(0);
    expect(s.calls).toEqual(["dur"]);
  });

  if (os === "android") it("KARŞIT: sayfa kayarken örtülü düğmeye basılmaz; sistemin elinden aldığı hareketin izi sonraki harekette basmaz", async () => {
    const covered = await screen({ cover: true });
    covered.press(0, "zemin");
    covered.scroll();
    covered.press(1, "dur", "ortu");
    covered.lift(1);
    expect(covered.calls).toEqual([]);
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "zemin");
    s.scroll();
    s.lift(0);
    s.press(0, "dur");
    s.lose();
    s.press(0, "zemin");
    s.scroll();
    s.lift(0, "dur");
    expect(s.calls).toEqual([]);
  });

  it("KARŞIT: noktadaki öğe okunamazsa hata fırlatılmaz, düğmeye basılmış sayılmaz", async () => {
    const s = await screen();
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const find = jest.spyOn(fabric, "findNodeAtPoint").mockImplementation(() => { throw new Error("yok"); });
    s.press(0, "zemin");
    s.press(1, "dur");
    find.mockRestore();
    s.lift(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(s.calls).toEqual(os === "android" ? [] : ["dur"]); // iPhone'da düğmenin kendi basışı sürer
  });

  if (os === "ios") it("KRİTİK: iPhone avucu iptal ederse durdurma sürer; iptal edilen parmağın kendisi basmaz", async () => {
    const s = await screen();
    s.press(0, "zemin");
    s.press(1, "dur");
    s.cancel(0);
    s.lift(1);
    expect(s.calls).toEqual(["dur"]);
    s.press(0, "zemin");
    s.press(1, "dur");
    s.cancel(1);
    s.press(1, "zemin");
    s.lift(1, "dur");
    expect(s.calls).toEqual(["dur"]);
  });
});
