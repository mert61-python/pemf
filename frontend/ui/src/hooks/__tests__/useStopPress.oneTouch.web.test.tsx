/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 · Y793 (gerçek tarayıcı, işlemci 6 kat yavaş, 62 basışın 1'i): basış sürerken sayfa kaydı, dokunuşun `click`i parmağın altına gelen ÖTEKİ
 * ACİL DURDUR'a düştü; acil durdurma bir kez o tıklamayla, bir kez basılan düğmenin 300 ms'lik yedeğiyle gitti. Aynı dokunuş artık bir kez durdurur.
 * HASTA GÜVENLİĞİ karşıtları: tıklama daha zayıf bir düğmeye düştüyse, hemen durdurmadıysa, başka yerdeyse ya da yeni bir dokunuşunsa yedek gider.
 * GERÇEK: react-native-web, React olay yolu, `performEmergencyStop`; sahte olan yalnız ağ.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockPost = jest.fn(async (_path: string, ..._rest: unknown[]) => ({ confirmed: true }));
jest.mock("@/services/apiClient", () => ({ apiPost: (path: string, ...rest: unknown[]) => mockPost(path, ...rest), authHeaders: () => ({}) }));

import React, { act } from "react";
import { Pressable } from "react-native";
import { Sahne } from "@/context/__tests__/operatorRig";
import { useStopPress } from "@/hooks/useStopPress";
import { performEmergencyStop } from "@/services/emergencyStop";
import { click, CLICK_WAIT_MS, pass, SETTLE_MS, tap, tapWhileScrolling, touch } from "./scrollTapRig";

const bridge = jest.fn(async () => ({ ok: true, json: async () => ({ confirmed: true }) }));
/** Acil durdurma kaç kez gitti (her gidişte köprü ucuna tek istek). */
const emergencies = () => bridge.mock.calls.length;
const weak = jest.fn();
const emergency = () => void performEmergencyStop();
function Stop({ name, onPress }: { name: string; onPress: () => void }) {
  return <Pressable {...useStopPress(onPress)} accessibilityLabel={name} />;
}

let s: Sahne;
let listening: number;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  (globalThis as { fetch: unknown }).fetch = bridge;
  listening = 0;
  const { addEventListener: add, removeEventListener: remove } = Document.prototype;
  jest.spyOn(document, "addEventListener").mockImplementation((...a: unknown[]) => { listening += 1; return add.apply(document, a as never); });
  jest.spyOn(document, "removeEventListener").mockImplementation((...a: unknown[]) => { listening -= 1; return remove.apply(document, a as never); });
  s = new Sahne();
});
afterEach(async () => {
  await pass(SETTLE_MS); // bekleyen `click` yutucusu belgede kalıp sonraki testin sayımına girmesin
  await s.sok();
  jest.restoreAllMocks();
  jest.useRealTimers();
});
/** `bir`: basılan düğme; `iki`: sayfa kayınca parmağın altına gelen. */
async function draw(one: () => void, two: () => void) {
  await s.ciz(<><Stop name="bir" onPress={one} /><Stop name="iki" onPress={two} /></>);
  listening = 0; // React'in ilk çizimde bağladıkları sayılmaz
  return [s.etiket("bir"), s.etiket("iki")];
}

it.each([0, 100, 299])("KRİTİK: dokunuşun `click`i (%s ms sonra) öteki ACİL DURDUR'a düşerse acil durdurma BİR kez gider", async (ms) => {
  const [one, two] = await draw(emergency, emergency);
  await tap(one);
  await pass(ms);
  await click(two, 104, 95);
  expect(emergencies()).toBe(1);
  await pass(SETTLE_MS);
  expect(emergencies()).toBe(1);
  expect(listening).toBe(0);
});

it("«Seansı durdur»a basılıp `click` ACİL DURDUR'a düştüyse ayrıca seans durdurma gitmez (acil durdurma onu kapsar)", async () => {
  const [one, two] = await draw(weak, emergency);
  await tap(one);
  await click(two);
  await pass(SETTLE_MS);
  expect([emergencies(), weak.mock.calls.length]).toEqual([1, 0]);
});

it("KRİTİK: ACİL DURDUR'a basılıp `click` daha zayıf düğmeye düştüyse acil durdurma YİNE gider", async () => {
  const [one, two] = await draw(emergency, weak);
  await tap(one);
  await click(two);
  expect([emergencies(), weak.mock.calls.length]).toEqual([0, 1]);
  await pass(CLICK_WAIT_MS);
  expect([emergencies(), weak.mock.calls.length]).toEqual([1, 1]);
});

it("KRİTİK: `click`in düştüğü düğme hemen durdurmuyorsa (önce soruyorsa) yedek gider", async () => {
  const [one, two] = await draw(emergency, () => void setTimeout(emergency, 5000));
  await tap(one);
  await click(two);
  await pass(CLICK_WAIT_MS);
  expect(emergencies()).toBe(1);
});

it("KRİTİK: başka yerdeki tıklama ya da kendiliğinden giden durdurma bu basışın yerine geçmez", async () => {
  const [one, two] = await draw(emergency, emergency);
  await tap(one);
  await click(two, 100, 111);
  expect(emergencies()).toBe(1);
  await pass(SETTLE_MS);
  expect(emergencies()).toBe(2);
  await tap(one);
  await act(async () => emergency());
  await pass(SETTLE_MS);
  expect(emergencies()).toBe(4);
});

describe("KRİTİK: ikinci gerçek basış kaybolmaz", () => {
  it("ilk basışın `click`i gelmeden öteki düğmeye basıldı: ikisi de durdurur", async () => {
    const [one, two] = await draw(emergency, emergency);
    await tap(one);
    await pass(100);
    await tap(two);
    await click(two);
    expect(emergencies()).toBe(1);
    await pass(SETTLE_MS);
    expect(emergencies()).toBe(2);
  });

  it("ilk basış ötekinden durdurduktan sonra AYNI düğmeye yeniden basıldı, `click` gelmedi: kendi süresinde durdurur", async () => {
    const [one, two] = await draw(emergency, emergency);
    await tap(one);
    await click(two);
    await pass(100);
    await tap(one);
    await pass(CLICK_WAIT_MS - 1);
    expect(emergencies()).toBe(1);
    await pass(1);
    expect(emergencies()).toBe(2);
    await pass(SETTLE_MS);
    expect(emergencies()).toBe(2);
    expect(listening).toBe(0);
  });

  it("ilk dokunuşun zayıf düğmeye düşen `click`inden sonra gelen basışın acil durdurması ilkinin yerine geçmez", async () => {
    await s.ciz(<><Stop name="bir" onPress={emergency} /><Stop name="iki" onPress={weak} /><Stop name="uc" onPress={emergency} /></>);
    await tap(s.etiket("bir"));
    await click(s.etiket("iki"));
    await tap(s.etiket("uc"));
    await click(s.etiket("uc"));
    await pass(SETTLE_MS);
    expect([emergencies(), weak.mock.calls.length]).toEqual([2, 1]);
  });
});

it("KRİTİK: basılan düğme o arada ekrandan kalksa da kural aynıdır; `click` hiç gelmediyse durdurma gider", async () => {
  const [one, two] = await draw(emergency, emergency);
  await tap(one);
  await click(two);
  await s.ciz(<Stop name="iki" onPress={emergency} />);
  await pass(SETTLE_MS);
  expect(emergencies()).toBe(1);
  await tapWhileScrolling(s.etiket("iki"));
  expect(emergencies()).toBe(2);
});

it("kendi `click`i gelen basış iz bırakmaz: sonraki dokunuşun kararı ona bakmaz", async () => {
  const [one, two] = await draw(emergency, emergency);
  await tap(one);
  await click(one);
  expect([emergencies(), listening]).toEqual([1, 0]);
  await act(async () => touch(two, "touchstart"));
  await act(async () => touch(two, "touchend"));
  await pass(SETTLE_MS);
  expect([emergencies(), listening]).toEqual([2, 0]);
});
