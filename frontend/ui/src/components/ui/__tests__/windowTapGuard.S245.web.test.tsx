/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 çift basış sınıfı, tarayıcı — GERÇEK onay sağlayıcısı, GERÇEK Modal, gerçek işaretçi olayları (işaretçi olayı RN-web `View`ına kadar
 * çıkmazsa pencere hiç beklemezdi).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false } } }) }));

import React, { act } from "react";
import { Text } from "react-native";
import { createRoot, type Root } from "react-dom/client";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { uygulamaIciOnay } from "@/services/okBridge";

let root: Root;
beforeEach(async () => {
  jest.useFakeTimers();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<ApprovalDialogProvider><div /></ApprovalDialogProvider>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  jest.useRealTimers();
});

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (el: HTMLElement) => act(async () => {
  for (const type of ["pointerdown", "pointerup"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true }));
  el.click();
});
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
/** Pencere hâlâ yerinde mi: kapanan RN-web Modal'ı geçiş boyunca `pointer-events: none` olur, basış alttakine geçer. */
const catches = () => {
  let el: HTMLElement | null = byId("onay-penceresi-kart");
  while (el && getComputedStyle(el).position !== "fixed") el = el.parentElement;
  return el !== null && getComputedStyle(el).pointerEvents !== "none";
};

it("KRİTİK: soruya çift basışın ikincisi alttaki ekrana düşmez; yanıt beklemeden verilir", async () => {
  let answer: boolean | undefined;
  await act(async () => { void uygulamaIciOnay({ baslik: "Kilidi aç", govde: "Açılsın mı?", tur: "onay" })!.then((v) => { answer = v; }); });
  await wait(400);
  await click(byId("onay-penceresi-onay")!);
  expect([answer, catches()]).toEqual([true, true]);
  await wait(TAP_GUARD_MS);
  expect(catches()).toBe(false);
});

it("KRİTİK: soruyu açan düğmeye çift basış soruyu yanıtlamaz; tek başına açılan uyarı beklemez", async () => {
  let answer: boolean | undefined;
  await act(async () => { void uygulamaIciOnay({ baslik: "Kilidi aç", govde: "Açılsın mı?", tur: "onay" })!.then((v) => { answer = v; }); });
  await wait(399);
  await click(byId("onay-penceresi-onay")!);
  expect(answer).toBeUndefined();
  await wait(1);
  await click(byId("onay-penceresi-vazgec")!);
  expect(answer).toBe(false);
  await wait(1000);
  let read = false;
  await act(async () => { void uygulamaIciOnay({ baslik: "Uyarı", govde: "a", tur: "uyari" })!.then(() => { read = true; }); });
  await click(byId("onay-penceresi-onay")!);
  expect(read).toBe(true);
});

it("KRİTİK (İNC K-2): basışla kapanan pencere yerinde beklerken Esc kapatma işini bir daha çalıştırmaz", async () => {
  const dismissed = jest.fn();
  const Asker = () => {
    const [open, setOpen] = React.useState(true);
    return <ScrollableModalCard visible={open} onRequestClose={dismissed} animate={false}><Text testID="onayla" onPress={() => setOpen(false)}>Onayla</Text></ScrollableModalCard>;
  };
  const escape = () => act(async () => { document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true })); });
  await act(async () => root.render(<Asker />));
  await wait(1000);
  await escape();
  expect(dismissed).toHaveBeenCalledTimes(1); // açıkken Esc çalışır
  await click(byId("onayla")!);
  await escape();
  expect(byId("onayla")).not.toBeNull(); // hâlâ yerinde
  expect(dismissed).toHaveBeenCalledTimes(1);
});
