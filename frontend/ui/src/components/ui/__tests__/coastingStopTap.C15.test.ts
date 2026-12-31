// Author: mertaygn, cglrgrkn
/**
 * C15 (Y792) · HASTA GÜVENLİĞİ — Android'de sayfa kendi kendine kayarken durdurma düğmesine yapılan ilk dokunuş. Olay sırası RN 0.85.3 kaynağından (0.88.2'ye dek aynı):
 * `touchStart` + aynı anda `touchCancel` + `scrollBeginDrag`, parmak kalkınca `scrollEndDrag` (Android yolu); ya da alan yanıtlayan olur ve
 * `touchEnd` gelir (JS yolu).
 */
import { createCoastingStopTap, pressStopAt, registerStopTarget } from "@/components/ui/coastingStopTap";

const touch = (timestamp: number, pageX = 100, pageY = 400, fingers = 1) => ({ nativeEvent: { timestamp, pageX, pageY, touches: Array(fingers).fill({}) } }) as never;
const scroll = (y: number, velocity?: { x: number; y: number }) => ({ nativeEvent: { contentOffset: { x: 0, y }, velocity } }) as never;
const still = { x: 0, y: 0 };

function setup() {
  const press = jest.fn();
  return { press, tap: createCoastingStopTap(press) };
}
/** Kayan sayfaya basış: iptal aynı dokunuş olayından doğar → aynı zaman damgası. */
function caught(tap: ReturnType<typeof createCoastingStopTap>, at = 1000, y = 640) {
  tap.onTouchStart(touch(at));
  tap.onTouchCancel(touch(at));
  tap.onScrollBeginDrag(scroll(y));
}

describe("Android yolu: dokunuşu alan keser", () => {
  it("KRİTİK: parmak kıpırdamadan kalkınca basılan noktaya bir kez basılır", () => {
    const { press, tap } = setup();
    caught(tap);
    expect(press).not.toHaveBeenCalled();
    tap.onScrollEndDrag(scroll(643, { x: 0, y: 0.05 }));
    expect(press.mock.calls).toEqual([[100, 400]]);
    tap.onScrollEndDrag(scroll(643, still));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("başlangıç bildirimi iptalden önce gelse de aynı", () => {
    const { press, tap } = setup();
    tap.onTouchStart(touch(5));
    tap.onScrollBeginDrag(scroll(640));
    tap.onTouchCancel(touch(5));
    tap.onScrollEndDrag(scroll(640));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["sayfa 8 px kaydı (yeni savurma)", 632, still],
    ["sayfa kenarda, yer değişmedi ama parmak hızla kalktı", 640, { x: 0, y: -0.9 }],
    ["yana hızlı çekiş", 640, { x: 0.5, y: 0 }],
  ])("KARŞIT: %s → basılmaz", (_ad, y, velocity) => {
    const { press, tap } = setup();
    caught(tap);
    tap.onScrollEndDrag(scroll(y, velocity));
    expect(press).not.toHaveBeenCalled();
  });

  it("KARŞIT: duran sayfada düğmeden başlayan sürükleme (iptal SONRA gelir) aynı yere dönse de basılmaz", () => {
    const { press, tap } = setup();
    tap.onTouchStart(touch(1000));
    tap.onTouchCancel(touch(1090));
    tap.onScrollBeginDrag(scroll(640));
    tap.onScrollEndDrag(scroll(640, still));
    expect(press).not.toHaveBeenCalled();
  });

  it("KARŞIT: iki parmak, başlangıç bildirimi olmayan bitiş ve dokunuşsuz sürükleme basmaz", () => {
    const { press, tap } = setup();
    tap.onTouchStart(touch(1, 100, 400, 2));
    tap.onTouchCancel(touch(1));
    tap.onScrollBeginDrag(scroll(640));
    tap.onScrollEndDrag(scroll(640, still));
    tap.onTouchStart(touch(2));
    tap.onTouchCancel(touch(2));
    tap.onScrollEndDrag(scroll(640, still));
    tap.onScrollBeginDrag(scroll(640));
    tap.onScrollEndDrag(scroll(640, still));
    expect(press).not.toHaveBeenCalled();
  });
});

describe("JS yolu: alan kendini kayıyor sanıp dokunuşu kendine alır", () => {
  it("KRİTİK: yanıtlayan alan oldu, parmak yerinde kalktı → basılır (yanıt bildirimi dokunuştan önce de gelir)", () => {
    const { press, tap } = setup();
    tap.onResponderGrant(touch(7));
    tap.onTouchStart(touch(7));
    tap.onTouchEnd(touch(60, 103, 404));
    expect(press.mock.calls).toEqual([[100, 400]]);
  });

  it("KARŞIT: dokunuş düğmeye vardıysa (alan yanıtlayan değil) ikinci kez basılmaz; parmak oynadıysa da basılmaz", () => {
    const { press, tap } = setup();
    tap.onResponderGrant(touch(7)); // önceki dokunuş
    tap.onTouchStart(touch(900));
    tap.onTouchEnd(touch(950));
    tap.onResponderGrant(touch(2000));
    tap.onTouchStart(touch(2000));
    tap.onTouchEnd(touch(2100, 100, 409));
    tap.onTouchEnd(touch(2200));
    expect(press).not.toHaveBeenCalled();
  });
});

describe("pressStopAt: noktanın altındaki durdurma düğmesi", () => {
  const box = (left: number, top: number, w: number, h: number) => ({ current: { measure: (cb: (...n: number[]) => void) => cb(0, 0, w, h, left, top) } });

  it("yalnız altındaki düğmeye, bir kez basar; sökülen ve ölçülemeyen düğme sayılmaz", () => {
    const first = jest.fn(), second = jest.fn(), gone = jest.fn();
    const off = [
      registerStopTarget({ node: { current: null }, press: gone }),
      registerStopTarget({ node: { current: {} }, press: gone }),
      registerStopTarget({ node: box(0, 300, 200, 48), press: first }),
      registerStopTarget({ node: box(0, 400, 200, 48), press: second }),
      registerStopTarget({ node: box(0, 400, 200, 48), press: gone }),
    ];
    pressStopAt(100, 410);
    expect([first.mock.calls.length, second.mock.calls.length, gone.mock.calls.length]).toEqual([0, 1, 0]);
    pressStopAt(0, 300); // köşe dahil
    pressStopAt(200, 348);
    expect(first).toHaveBeenCalledTimes(2);
    for (const [x, y] of [[-1, 320], [201, 320], [100, 299], [100, 349]]) pressStopAt(x, y);
    expect(first).toHaveBeenCalledTimes(2);
    off.forEach((f) => f());
    pressStopAt(100, 410);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
