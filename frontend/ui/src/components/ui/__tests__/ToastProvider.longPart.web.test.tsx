/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-6 — telefonda "Raporlar klasörü açıldı: <yol>" balonu ekrandan geniş çiziliyordu: 45 harflik kesintisiz parça bölünmüyor, sayfa yana
 * kayıyor, alttaki pencerenin × düğmesi ekran dışında kalıyordu. Yazı, satıra sığmayan parçayı böler; olağan sözcükler ortadan bölünmez
 * (`break-all` değil). Gerçek: ToastProvider, react-native-web'in ürettiği stil. Genişlik ölçümü gerçek tarayıcıda yapılır (jsdom yerleşim yapmaz).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
import React, { act } from "react";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { ekranEni, Sahne } from "../../../context/__tests__/operatorRig";

let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
let s: Sahne;
beforeEach(() => { s = new Sahne(); });
afterEach(async () => { await s.sok(); });

it.each([[320, 640], [390, 844], [1280, 800]])("KRİTİK: %i px'te ileti uzun parçayı böler, sözcükleri ortadan bölmez", async (width, height) => {
  ekranEni(width, height);
  await s.ciz(<ToastProvider><Reader /></ToastProvider>);
  const text = `Raporlar klasörü açıldı: ${"C:\\Users\\klinik\\Belgeler\\PEMF_Vet_Raporlari_2026".slice(0, 45)}`;
  await act(async () => { show(text, "success"); });
  const message = [...document.querySelectorAll<HTMLElement>('[role="alert"] *')].find((e) => e.textContent === text && e.children.length === 0)!;
  const css = getComputedStyle(message);
  // `anywhere` en dar genişliği de küçültür; `break-word` küçültmez, balon yine taşardı.
  expect([css.getPropertyValue("overflow-wrap"), css.getPropertyValue("word-break")]).toEqual(["anywhere", ""]);
});
