/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * BG95 — bilgisayarda «Tümünü gör» TAMAMI görünen bildirimde de yazıyordu (sezgi satıra 34 karakter sayar). Web'de kutu ölçülür: ipucu
 * yalnız metin gerçekten kesikse çıkar; genişlik sonradan değişince (dönen ekran, daralan panel) yeniden ölçülür. Dokunuş HER ZAMAN açar.
 */
/** RN-web `onLayout`'un tarayıcıdaki tetiği (jsdom'da yok): gözlenen kutular + çağrılacak işlev. */
const mockGozlem: { kutular: Element[]; tetikle: ((e: { target: Element }[]) => void) | null } = { kutular: [], tetikle: null };
jest.mock("react-native", () => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    constructor(f: (e: { target: Element }[]) => void) { mockGozlem.tetikle = f; }
    observe(k: Element) { mockGozlem.kutular.push(k); }
    unobserve(k: Element) { mockGozlem.kutular = mockGozlem.kutular.filter((x) => x !== k); }
  };
  return jest.requireActual("react-native-web");
});

import React, { act } from "react";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { kirpildiMi } from "@/utils/textTrim";
import { Sahne } from "../../../context/__tests__/operatorRig";

const UZUN = "Seans alan kaydı başladı: alan_kaydi_2026-12-22_10-31-07_hasta-ornek_bobin1-7.csv — rapor klasöründe, Raporlar ekranından açılır.";
const kutu = { clientHeight: 54, clientWidth: 600, scrollHeight: 54, scrollWidth: 600 };
let s: Sahne;
const asil: Record<string, PropertyDescriptor | undefined> = {};
beforeEach(() => {
  Object.assign(kutu, { clientHeight: 54, clientWidth: 600, scrollHeight: 54, scrollWidth: 600 });
  for (const ad of Object.keys(kutu) as (keyof typeof kutu)[]) {
    asil[ad] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, ad);
    Object.defineProperty(HTMLElement.prototype, ad, { configurable: true, get: () => kutu[ad] });
  }
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  for (const ad of Object.keys(asil)) {
    if (asil[ad]) Object.defineProperty(HTMLElement.prototype, ad, asil[ad]!);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[ad];
  }
});
const ipucu = () => !!document.querySelector('[data-testid="m-ipucu"]');
const ciz = (metin: string, satir = 3) => s.ciz(<ExpandableText satir={satir} testID="m">{metin}</ExpandableText>);

it("KRİTİK: uzun ama TAMAMI görünen metinde «Tümünü gör» YOK; dokunuş yine açar", async () => {
  await ciz(UZUN);
  expect(ipucu()).toBe(false);
  await s.testIdTikla("m");
  expect(document.querySelector('[data-testid="m"]')?.getAttribute("aria-expanded")).toBe("true");
  expect(ipucu()).toBe(false); // göz R1-30: ek yazı gelmedi, «Daha az» da yazmaz
});

it.each([["alttan", { scrollHeight: 90 }], ["sağdan (tek satır)", { scrollWidth: 900 }]])("KRİTİK: kutudan %s taşan metinde ipucu VAR — kısa olsa da", async (_ad, tasma) => {
  Object.assign(kutu, tasma);
  await ciz("kısa");
  expect(ipucu()).toBe(true);
  await s.testIdTikla("m");
  expect(document.querySelector('[data-testid="m-ipucu"]')?.textContent).toMatch(/Daha az/); // kırpılmış metin açılınca kapatma yolu yazar
});

it("testID verilmeyen metin de çizilir ve iç öğelere uydurma kimlik yazmaz", async () => {
  await s.ciz(<ExpandableText satir={3}>{UZUN}</ExpandableText>);
  expect(document.body.textContent).toContain(UZUN.slice(0, 40));
  expect(document.querySelector('[data-testid*="undefined"]')).toBeNull();
});

it("metin değişince yeniden ölçülür (geç gelen uzun bildirim)", async () => {
  await ciz("kısa");
  expect(ipucu()).toBe(false);
  kutu.scrollHeight = 90;
  await ciz(UZUN);
  expect(ipucu()).toBe(true);
});

it("KRİTİK: metin aynıyken kutu daralınca (dönen ekran, daralan panel) yeniden ölçülür", async () => {
  await ciz(UZUN);
  expect([ipucu(), mockGozlem.kutular.length > 0]).toEqual([false, true]);
  kutu.scrollHeight = 90;
  await act(async () => {
    mockGozlem.tetikle!(mockGozlem.kutular.map((target) => ({ target })));
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(ipucu()).toBe(true);
});

it("kapatılınca yeniden ölçülür: açıkken daralan ekranda ipucu kaybolmaz", async () => {
  await ciz(UZUN);
  await s.testIdTikla("m");
  kutu.scrollHeight = 90;
  await s.testIdTikla("m");
  expect(ipucu()).toBe(true);
});

it("ölçülemeyen kutuda (0 px) sezgi kalır: kırpılmış olabilecek metinde ipucu VAR", async () => {
  kutu.clientHeight = 0;
  await ciz(UZUN);
  expect(ipucu()).toBe(true);
  expect([kirpildiMi(null), kirpildiMi({}), kirpildiMi({ clientHeight: 10 }), kirpildiMi({ clientHeight: 10, clientWidth: 10 }),
    kirpildiMi({ clientHeight: 10, clientWidth: 10, scrollHeight: 10 }),
    // çizilmemiş kutu: tek boyutu 0 olsa da ölçü sayılmaz (taşma değerleri dolu görünse bile)
    kirpildiMi({ clientHeight: 10, clientWidth: 0, scrollHeight: 30, scrollWidth: 30 })]).toEqual([null, null, null, null, null, null]);
  expect([kirpildiMi({ clientHeight: 54, clientWidth: 600, scrollHeight: 55, scrollWidth: 601 }), kirpildiMi({ clientHeight: 54, clientWidth: 600, scrollHeight: 56, scrollWidth: 600 })]).toEqual([false, true]);
});
