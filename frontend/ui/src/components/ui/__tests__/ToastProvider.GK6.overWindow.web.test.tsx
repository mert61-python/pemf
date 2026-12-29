/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GK6a YENİ-A4 (web) — Seans Detayı penceresi açıkken "Raporlar klasörüne kaydedildi" iletisi karartmanın altında soluk kalıyordu: pencere
 * `document.body`'ye z-index 9999 ile çizilir, ileti uygulama kökünün içindeydi. İleti pencerenin üstünde, öğretici kartının ve ACİL
 * DURDUR'un altındadır; hiçbir elemanı basış almaz (altındaki düğme basılır).
 * GERÇEK: ToastProvider, Modal, TopLayer.web, react-native-web stilleri. Gerçek tarayıcı ölçümü ayrıca yapılır (jsdom yerleşim yapmaz).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
// Testte react-native-web canlandırmayı anında bitiren sahtesini seçer; sönmenin yarıda kesilmesi ancak gerçeğiyle ölçülür.
jest.mock("react-native-web/dist/cjs/vendor/react-native/Animated/AnimatedMock", () => jest.requireActual("react-native-web/dist/cjs/vendor/react-native/Animated/AnimatedImplementation"));
jest.mock("@/components/ui/TopLayer", () => jest.requireActual("@/components/ui/TopLayer.web"));
import React, { act } from "react";
import { Text, View } from "react-native";
import { GES_WEB_KATMAN } from "@/components/ui/GlobalEmergencyStop";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ToastProvider, tostSuresi, useToast } from "@/components/ui/ToastProvider";
import { OGRETICI_WEB_KATMANI } from "@/tutorial/TutorialLayer";
import { ekranEni, Sahne } from "../../../context/__tests__/operatorRig";

let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
/** Elemanın body düzeyindeki katmanı: body'ye en yakın, konumlu ve z-index'i olan ata belirler. */
function layer(el: Element): number {
  let z = 0;
  for (let cur: Element | null = el; cur && cur !== document.body; cur = cur.parentElement) {
    const cs = getComputedStyle(cur);
    if (cs.position !== "" && cs.position !== "static" && cs.zIndex !== "" && cs.zIndex !== "auto") z = Number(cs.zIndex);
  }
  return z;
}
let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(async () => { await s.sok(); });

it.each([[390, 844], [1707, 960]])("KRİTİK: %i px'te ileti açık pencerenin üstünde; öğretici ve ACİL DURDUR onun üstünde; basış almaz", async (width, height) => {
  ekranEni(width, height);
  const text = "Raporlar klasörüne kaydedildi";
  await s.ciz(
    // Uygulamadaki gibi: kök bir View'dur (react-native-web onu z-index 0'lı ayrı yığın yapar).
    <View>
      <ToastProvider>
        <Reader />
        <ScrollableModalCard visible onRequestClose={() => {}}><Text>Seans Detayı</Text></ScrollableModalCard>
      </ToastProvider>
    </View>,
  );
  await act(async () => { show(text, "success"); });
  const alerts = [...document.querySelectorAll<HTMLElement>('[role="alert"]')];
  expect(alerts).toHaveLength(1);
  const windowText = [...document.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent === "Seans Detayı")!;
  expect(layer(windowText)).toBe(9999);
  expect(layer(alerts[0])).toBeGreaterThan(9999);
  expect(layer(alerts[0])).toBeLessThan(OGRETICI_WEB_KATMANI);
  expect(OGRETICI_WEB_KATMANI).toBeLessThan(GES_WEB_KATMAN);
  // Pencere kaydırılsa da yerinde kalır.
  expect(getComputedStyle(alerts[0].parentElement!).position).toBe("fixed");
  expect([alerts[0], alerts[0].parentElement!].map((e) => getComputedStyle(e).pointerEvents)).toEqual(["none", "none"]);
});

it("KRİTİK: eski ileti sönerken gelen yeni ileti onunla birlikte silinmez, kendi süresince durur", async () => {
  jest.useFakeTimers();
  try {
    const [first, second] = ["Kaydedildi", "Cihaz bağlantısı koptu"];
    const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
    const shown = () => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent);
    await s.ciz(<ToastProvider><Reader /></ToastProvider>);
    await act(async () => { show(first, "success"); });
    await pass(tostSuresi(first) + 150); // 300 ms'lik sönme sürüyor
    expect(shown()).toEqual([first]);
    await act(async () => { show(second, "error"); });
    await pass(1000);
    expect(shown()).toEqual([second]);
    await pass(tostSuresi(second));
    expect(shown()).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});
