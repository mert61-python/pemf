/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: sayfa savrulup kendi kendine kayarken durdurma düğmesine yapılan ilk basış yutuluyordu (gerçek tarayıcı, 0–200 ms içinde
 * 40 basışın 39'u durdurmadı): tarayıcı o dokunuşu "kaymayı durdur" sayar, `click` üretmez, `onPress` hiç gelmez.
 * GERÇEK: react-native-web `Pressable` / `TouchableOpacity`, React olay yolu. Olay sırası başsız tarayıcıda ölçülenin aynısı (`scrollTapRig`).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { act } from "react";
import { Pressable, TouchableOpacity } from "react-native";
import { House } from "lucide-react-native";
import { ShellNavButton } from "@/components/ui/ShellNavButton";
import { Sahne } from "@/context/__tests__/operatorRig";
import { useStopPress } from "@/hooks/useStopPress";
import { click, CLICK_WAIT_MS, pass, SETTLE_MS, tap, tapWhileScrolling, touch } from "./scrollTapRig";

const stop = jest.fn();
type Kind = typeof Pressable | typeof TouchableOpacity;
function Stop({ onPress = stop, enabled, kind: K = Pressable }: { onPress?: (...a: unknown[]) => void; enabled?: boolean; kind?: Kind }) {
  return <K {...useStopPress(onPress, enabled)} accessibilityLabel="dur" />;
}

let s: Sahne;
beforeEach(() => {
  jest.useFakeTimers();
  stop.mockClear();
  s = new Sahne();
});
afterEach(async () => {
  await pass(SETTLE_MS); // bekleyen `click` yutucusu belgede kalıp sonraki testin ilk tıklamasını yutmasın
  await s.sok();
  jest.useRealTimers();
});
const draw = async (el = <Stop />) => { await s.ciz(el); return s.etiket("dur"); };

it.each([["Pressable", Pressable], ["TouchableOpacity", TouchableOpacity]] as const)("`click`i yutulan basış durdurur, bir kez (%s)", async (_ad, kind) => {
  await tapWhileScrolling(await draw(<Stop kind={kind} />));
  expect(stop).toHaveBeenCalledTimes(1);
});

it("`touchend`de hemen değil, `click`in gelmediği anlaşılınca (300 ms) durdurur", async () => {
  await tap(await draw());
  await pass(CLICK_WAIT_MS - 1);
  expect(stop).not.toHaveBeenCalled();
  await pass(1);
  expect(stop).toHaveBeenCalledTimes(1);
});

it.each([1, 200, 299])("`click` geldiyse (%s ms sonra) tek çağrı, olay aynen geçer", async (ms) => {
  const el = await draw();
  await tap(el);
  await pass(ms);
  await click(el);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(stop.mock.calls[0][0]).toMatchObject({ type: "click" });
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

describe("ek yol çalıştıktan sonra gelen `click`", () => {
  it("o basışınsa (400 ms) ikinci kez durdurmaz; yalnız bir `click` yutulur", async () => {
    const el = await draw();
    await tap(el);
    await pass(400);
    expect(stop).toHaveBeenCalledTimes(1);
    await click(el, 103, 98);
    expect(stop).toHaveBeenCalledTimes(1);
    await click(el);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("aynı yere gelen «Başlat»ı da çalıştırmaz", async () => {
    const start = jest.fn();
    await tap(await draw());
    await pass(400);
    await s.ciz(<TouchableOpacity onPress={start} accessibilityLabel="basla" />);
    await click(s.etiket("basla"));
    expect(start).not.toHaveBeenCalled();
    await click(s.etiket("basla"));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("yeni dokunuş yutmayı kaldırır: ikinci gerçek basış kaybolmaz", async () => {
    const el = await draw();
    await tap(el);
    await pass(CLICK_WAIT_MS);
    await tap(el);
    await click(el);
    expect(stop).toHaveBeenCalledTimes(2);
    await pass(SETTLE_MS);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("başka yerdeki tıklamaya ve 1,5 sn sonrasına karışmaz", async () => {
    const el = await draw();
    await tap(el);
    await pass(CLICK_WAIT_MS);
    await click(el, 100, 111);
    expect(stop).toHaveBeenCalledTimes(2);
    await pass(1499);
    await click(el, 100, 111);
    expect(stop).toHaveBeenCalledTimes(3);
    await pass(1);
    await click(el);
    expect(stop).toHaveBeenCalledTimes(4);
  });
});

it("parmak oynadıysa (yeni savurma) durdurmaz: yolda ya da kalkarken 10 px'i aşan basış, geri gelse de", async () => {
  const el = await draw();
  await act(async () => touch(el, "touchstart", 100, 100));
  await act(async () => touch(el, "touchmove", 100, 111));
  await act(async () => touch(el, "touchmove", 100, 100));
  await act(async () => touch(el, "touchend", 100, 100));
  await pass(SETTLE_MS);
  await act(async () => touch(el, "touchstart", 100, 100));
  await act(async () => touch(el, "touchend", 100, 111)); // tarayıcı küçük oynamayı `touchmove` ile bildirmeyebilir
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
});

it("parmak 10 px'e kadar oynadıysa basıştır", async () => {
  const el = await draw();
  await act(async () => touch(el, "touchstart", 100, 100));
  await act(async () => touch(el, "touchmove", 106, 108));
  await act(async () => touch(el, "touchend", 106, 108));
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("dokunuş olmadan gelen `click` (fare, klavye) eskisi gibi hemen durdurur", async () => {
  const el = await draw();
  await click(el);
  await click(el);
  expect(stop).toHaveBeenCalledTimes(2);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(2);
});

it("iki parmak (yakınlaştırma) ve iptal edilen dokunuş durdurmaz", async () => {
  const el = await draw();
  await act(async () => touch(el, "touchstart"));
  await act(async () => touch(el, "touchstart", 100, 100, 2));
  await act(async () => touch(el, "touchend"));
  await pass(SETTLE_MS);
  await act(async () => touch(el, "touchstart"));
  await act(async () => touch(el, "touchcancel"));
  await act(async () => touch(el, "touchend"));
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
});

it("art arda iki yutulan basış ilkinin süresinde durdurur (ikincisi geciktirmez)", async () => {
  const el = await draw();
  await tap(el);
  await pass(100);
  await tap(el);
  await pass(140);
  expect(stop).toHaveBeenCalledTimes(1);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("basıldığı andaki eylem çağrılır: düğme o arada «Başlat»a dönerse seans başlamaz", async () => {
  const start = jest.fn();
  await tap(await draw());
  await s.ciz(<Stop onPress={start} enabled={false} />);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(start).not.toHaveBeenCalled();
});

it("düğme basıştan hemen sonra ekrandan kalksa da durdurma gider", async () => {
  await tap(await draw());
  await s.ciz(<></>);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("durdurma olmayan düğmede (kapalı) ek yol yoktur", async () => {
  const el = await draw(<Stop enabled={false} />);
  await tapWhileScrolling(el);
  expect(stop).not.toHaveBeenCalled();
  await click(el);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("KRİTİK: sayfa savrulurken alt menüye ilk dokunuş da ekranı açar (40 denemenin 20'sinde açılmıyordu); `click` geldiyse bir kez", async () => {
  const el = await draw(<ShellNavButton label="dur" icon={House} active={false} place="bottom" onPress={stop} testID="menu-control" />);
  await tapWhileScrolling(el);
  expect(stop).toHaveBeenCalledTimes(1);
  await tap(el);
  await click(el);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(2);
  await act(async () => { touch(el, "touchstart"); touch(el, "touchmove", 100, 60); touch(el, "touchend", 100, 40); });
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(2); // parmak menüden savurdu: ekran değişmez
});

it("KARŞIT: bilgisayarın kenar menüsünde ek yol yoktur", async () => {
  await tapWhileScrolling(await draw(<ShellNavButton label="dur" icon={House} active={false} place="sidebar" onPress={stop} testID="menu-control" />));
  expect(stop).not.toHaveBeenCalled();
});
