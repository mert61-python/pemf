/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5: 320 px'te büyük yazıyla alt çubuğun adları sözcük ortasından bölünmez («Ekra / n», «Fazl / a»). Kural burada, gerçek enler gerçek
 * tarayıcıda ölçülür (jsdom yerleşim yapmaz: `scrollWidth` / `clientWidth` elle verilir).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { act } from "react";
import { House } from "lucide-react-native";
import { Platform, View } from "react-native";
import { ShellNavButton } from "@/components/ui/ShellNavButton";
import { Sahne } from "@/context/__tests__/operatorRig";
import { RAIL_MIN_FONT, useNavLabelFit } from "@/hooks/useNavLabelFit";

let layout: (width: number) => void;
function Bar({ names = "Ana Ekran|Deney", selected = "deney", minScale }: { names?: string; selected?: string; minScale?: number }) {
  const nav = useNavLabelFit(names, selected, minScale);
  layout = (width) => nav.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height: 60 } } } as never);
  return (
    <View ref={nav.bar} testID="bar">
      {["Ana Ekran", "Deney"].map((text) => <ShellNavButton key={text} label={text} icon={House} active={false} place="bottom" fit={nav.fit} onPress={jest.fn()} testID={text} />)}
      <ShellNavButton label="Ray" icon={House} active={false} place="rail" fit={nav.fit} onPress={jest.fn()} testID="ray" />
    </View>
  );
}

let s: Sahne;
const el = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
let fullFont = 0;
/** Çubuğun eni `have`, içindekilerin tam boy yazıyla istediği en `need`; `fixed` px'i yazıyla küçülmez (boşluklar). */
async function measure(have: number, need: number, fixed = 0) {
  fullFont ||= font("Ana Ekran");
  Object.defineProperty(el("bar"), "clientWidth", { value: have, configurable: true });
  Object.defineProperty(el("bar"), "scrollWidth", { get: () => fixed + (need - fixed) * (font("Ana Ekran") / fullFont), configurable: true });
  await act(async () => { layout(have); });
  for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });
}
/** Satır içi değer önce: jsdom hesaplanmış stili önbelleğe alır, sonradan değişen satır içi değeri görmez. */
const font = (id: string) => {
  const text = Array.from(el(id).querySelectorAll("div")).find((e) => e.textContent && !e.children.length)!;
  return parseFloat(text.style.fontSize || getComputedStyle(text).fontSize);
};
/** Sözcüğün bölünmemesi: öğe en uzun sözcüğünden dar olamaz. */
const whole = (id: string) => /min-content/.test(getComputedStyle(el(id)).minWidth) || /min-content/.test(el(id).getAttribute("style") ?? "");

beforeEach(async () => {
  s = new Sahne();
  await s.ciz(<Bar />);
});
afterEach(() => s.sok());

it("KRİTİK: ad en uzun sözcüğünden dar olmaz; yer yetiyorsa yazı küçülmez", async () => {
  const full = font("Ana Ekran");
  await measure(320, 320);
  expect([whole("Ana Ekran"), whole("Deney"), font("Ana Ekran")]).toEqual([true, true, full]);
});

it("KRİTİK: sığmazsa bütün adlar sığana dek birlikte küçülür; yan menüde (ray) de", async () => {
  const full = font("Ana Ekran");
  await measure(320, 336);
  expect(font("Ana Ekran") / full).toBeCloseTo(0.95, 5);
  expect([font("Deney"), font("ray")]).toEqual([font("Ana Ekran"), font("Ana Ekran")]);
  expect([whole("Ana Ekran"), whole("ray")]).toEqual([true, true]);
});

it("KRİTİK: rayda yazı 11 px'in altına inmez (UX-108); inmesi gerekirse tam boyda kalır, ad bölünür", async () => {
  const full = font("Ana Ekran");
  await s.ciz(<Bar minScale={RAIL_MIN_FONT / full} />);
  await measure(87, 87 * (full / RAIL_MIN_FONT) * 0.99);
  expect(font("ray")).toBeGreaterThanOrEqual(RAIL_MIN_FONT);
  expect(font("ray")).toBeLessThan(full);
  await measure(88, 88 * (full / RAIL_MIN_FONT) * 1.03);
  expect([font("ray"), whole("ray")]).toEqual([full, false]);
});

it("KRİTİK: «Daha Fazla» açılınca en değişmez, yerleşim olayı gelmez: yeni adlar için yeniden ölçülür", async () => {
  const full = font("Ana Ekran");
  await measure(320, 320);
  Object.defineProperty(el("bar"), "scrollWidth", { get: () => 400 * (font("Ana Ekran") / full), configurable: true });
  await s.ciz(<Bar names="Ana Ekran|Deney|Simülasyon" />);
  for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });
  expect(font("Ana Ekran") / full).toBeCloseTo(0.8, 5);
});

it("KRİTİK: seçilen ad kalın yazılır ve genişler: en ve adlar aynı kalsa da yeniden ölçülür («Hayvanların / m»); sonra başka ad seçilince yazı büyüyüp oynamaz", async () => {
  const full = font("Ana Ekran");
  await measure(320, 320);
  const need = (width: number) => Object.defineProperty(el("bar"), "scrollWidth", { get: () => width * (font("Ana Ekran") / full), configurable: true });
  const select = async (selected: string) => {
    await s.ciz(<Bar selected={selected} />);
    for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });
  };
  need(400);
  await select("ana-ekran");
  expect(font("Ana Ekran") / full).toBeCloseTo(0.8, 5);
  need(320);
  await select("deney");
  expect(font("Ana Ekran") / full).toBeCloseTo(0.8, 5);
});

it("KRİTİK: boşluklar küçülmediği için hâlâ taşıyorsa, yeni yerleşim olayı gelmeden bir daha küçülür (İngilizce Araştırma, 320 px)", async () => {
  const full = font("Ana Ekran");
  await measure(320, 376, 80);
  expect(el("bar").scrollWidth).toBeLessThanOrEqual(320);
  expect(font("Ana Ekran") / full).toBeCloseTo(0.81, 5);
});

it("KRİTİK: 0,7 kattan küçüğü gerekirse küçültmez, bölünmeye izin verir: çubuktan taşan düğmeye basılamazdı", async () => {
  const full = font("Ana Ekran");
  await measure(320, 458);
  expect([font("Ana Ekran"), whole("Ana Ekran")]).toEqual([full, false]);
  await measure(320, 457 * 0.999); // aynı ende yeniden denenmez
  expect(font("Ana Ekran")).toBe(full);
});

it("en değişince (telefon yan dönünce) baştan denenir", async () => {
  const full = font("Ana Ekran");
  await measure(320, 336);
  await measure(640, 640);
  expect([font("Ana Ekran"), whole("Ana Ekran")]).toEqual([full, true]);
});

it("telefon uygulamasında ölçüm yapılmaz (yazıyı sistem küçültür)", async () => {
  const full = font("Ana Ekran");
  const os = Platform.OS;
  (Platform as { OS: string }).OS = "android";
  await measure(320, 336);
  (Platform as { OS: string }).OS = os;
  await s.ciz(<Bar />); // o arada tutulan bir oran olsaydı burada görünürdü
  expect(font("Ana Ekran")).toBe(full);
});

it("çubuk ölçümden önce ekrandan kalkarsa (çıkış yapıldı) hata çıkmaz", async () => {
  const failed = jest.fn();
  window.addEventListener("error", failed);
  await act(async () => { layout(320); });
  s.sok();
  await new Promise((done) => setTimeout(done, 60));
  window.removeEventListener("error", failed);
  expect(failed).not.toHaveBeenCalled();
});
