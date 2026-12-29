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
import { Sahne } from "@/context/__tests__/operatorRig";
import { useStopPress } from "@/hooks/useStopPress";
import { pass, scrollPage, SETTLE_MS, tapWhileScrolling, touch } from "./scrollTapRig";

const stop = jest.fn();
function Stop({ onPress = stop, enabled, kind: Kind = Pressable }: { onPress?: (...a: unknown[]) => void; enabled?: boolean; kind?: typeof Pressable | typeof TouchableOpacity }) {
  return <Kind {...useStopPress(onPress, enabled)} accessibilityLabel="dur" />;
}

let s: Sahne;
beforeAll(() => { jest.useFakeTimers(); }); // saat dosya boyunca tek: sıfırlanırsa önceki testin kaydırması "gelecekte" kalır
afterAll(() => { jest.useRealTimers(); });
beforeEach(() => {
  stop.mockClear();
  s = new Sahne();
});
afterEach(() => s.sok());
const draw = async (el = <Stop />) => { await s.ciz(el); await pass(SETTLE_MS); return s.etiket("dur"); };
const down = (el: Element, x?: number, y?: number, fingers?: number) => act(async () => touch(el, "touchstart", x, y, fingers));
const up = (el: Element, x?: number, y?: number) => act(async () => touch(el, "touchend", x, y));

it.each([["Pressable", Pressable], ["TouchableOpacity", TouchableOpacity]] as const)("kayarken yutulan basış durdurur, bir kez (%s)", async (_ad, kind) => {
  const el = await draw(<Stop kind={kind} />);
  await tapWhileScrolling(el);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("`touchend`de hemen değil, `click`in gelmediği anlaşılınca (100 ms) durdurur", async () => {
  const el = await draw();
  scrollPage();
  await down(el);
  await up(el);
  await pass(99);
  expect(stop).not.toHaveBeenCalled();
  await pass(1);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("kayarken basışın `click`i geldiyse yine tek çağrı, olay aynen geçer", async () => {
  const el = await draw();
  scrollPage();
  await down(el);
  await up(el);
  await act(async () => el.click());
  expect(stop).toHaveBeenCalledTimes(1);
  expect(stop.mock.calls[0][0]).toMatchObject({ type: "click" });
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("parmak oynadıysa (yeni savurma) durdurmaz: yolda ya da kalkarken 10 px'i aşan basış, geri gelse de", async () => {
  const el = await draw();
  scrollPage();
  await down(el, 100, 100);
  await act(async () => touch(el, "touchmove", 100, 111));
  await act(async () => touch(el, "touchmove", 100, 100));
  await up(el, 100, 100);
  await pass(SETTLE_MS);
  scrollPage();
  await down(el, 100, 100);
  await up(el, 100, 111); // tarayıcı küçük oynamayı `touchmove` ile bildirmeyebilir
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
});

it("parmak 10 px'e kadar oynadıysa basıştır", async () => {
  const el = await draw();
  scrollPage();
  await down(el, 100, 100);
  await act(async () => touch(el, "touchmove", 106, 108));
  await up(el, 106, 108);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("kayma yoksa eskisi gibi: yalnız `click` durdurur", async () => {
  const el = await draw();
  await down(el);
  await up(el);
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
  await act(async () => el.click());
  expect(stop).toHaveBeenCalledTimes(1);
});

it("son kaydırmadan 150 ms geçtiyse sayfa duruyordur, geçmediyse kayıyordur", async () => {
  const el = await draw();
  scrollPage();
  await pass(151);
  await down(el);
  await up(el);
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
  scrollPage();
  await pass(150);
  await down(el);
  await up(el);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("yüklü sayfada kaydırma olayı dokunuştan SONRA işlenirse de basış yutulmaz", async () => {
  const el = await draw();
  await down(el);
  scrollPage();
  await up(el);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("iki parmak (yakınlaştırma) ve iptal edilen dokunuş durdurmaz", async () => {
  const el = await draw();
  scrollPage();
  await down(el);
  await down(el, 100, 100, 2);
  await up(el);
  await pass(SETTLE_MS);
  scrollPage();
  await down(el);
  await act(async () => touch(el, "touchcancel"));
  await up(el);
  await pass(SETTLE_MS);
  expect(stop).not.toHaveBeenCalled();
});

it("art arda iki yutulan basış ilkinin süresinde durdurur (ikincisi geciktirmez)", async () => {
  const el = await draw();
  scrollPage();
  await down(el);
  await up(el);
  await pass(60);
  await down(el);
  await up(el);
  await pass(40);
  expect(stop).toHaveBeenCalledTimes(1);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("basıldığı andaki eylem çağrılır: düğme o arada «Başlat»a dönerse seans başlamaz", async () => {
  const start = jest.fn();
  const el = await draw();
  scrollPage();
  await down(el);
  await up(el);
  await s.ciz(<Stop onPress={start} enabled={false} />);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
  expect(start).not.toHaveBeenCalled();
});

it("düğme basıştan hemen sonra ekrandan kalksa da durdurma gider", async () => {
  const el = await draw();
  scrollPage();
  await down(el);
  await up(el);
  await s.ciz(<></>);
  await pass(SETTLE_MS);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("durdurma olmayan düğmede (kapalı) ek yol yoktur", async () => {
  const el = await draw(<Stop enabled={false} />);
  await tapWhileScrolling(el);
  expect(stop).not.toHaveBeenCalled();
  await act(async () => el.click());
  expect(stop).toHaveBeenCalledTimes(1);
});
