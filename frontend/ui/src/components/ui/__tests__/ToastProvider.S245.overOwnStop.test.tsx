// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #3 — telefonda «Çıkmak için bir kez daha basın» iletisi sayfanın kendi ACİL DURDUR düğmesini örtüyordu: ekranda ikinci bir durdurma düğmesi
 * göründüğü için yüzen düğme çıkmıyor, ileti de onun boş yerine çiziliyordu. İleti, görünen her durdurma düğmesinin üstünde durur.
 * GERÇEK: ToastProvider, KendiDurdurmaIsareti. Sahte: düğüm ölçüsü (`measureInWindow`), kabuk türü.
 */
let mockShell: "bottom" | "sidebar" = "bottom";
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockShell === "bottom" ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 30, bottom: 0, left: 0, right: 0 }) }));

import React, { useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { KendiDurdurmaIsareti } from "@/components/ui/OwnStopControl";
import { openWindow } from "@/components/ui/openWindows";
import { useToastAvoids } from "@/components/ui/ownStops";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { platformConfirm } from "@/services/apiClient";

type Measure = (x: number, y: number, w: number, h: number) => void;
let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
/** Sonucun «Onayla / Düzelt / Reddet» satırı ya da pencerenin başlığı. */
function Row({ drawn }: { drawn: boolean }) {
  const ref = useRef<View>(null);
  useToastAvoids(ref, drawn);
  return <View ref={ref} testID="satir" />;
}
function Stop() {
  const ref = useRef<View>(null);
  return <><View ref={ref} testID="durdur" /><KendiDurdurmaIsareti hedef={ref} /></>;
}

/** Pencere 844 px; iletinin üstü bulunduğu `bottom`dan hesaplanır, düğmeninki sabit. */
const WINDOW = 844;
const HEIGHT = 60;
const stop = { top: 0, height: 62 };
const row = { top: 0, height: 0 };
/** Ekranın ortasında açılan sorunun başlığı: üstteki iletiden uzakta. */
const question = { top: 360, height: 56 };
let u: ReturnType<typeof render>;
let message = "";
const box = () => {
  let n = u.getByText(message).parent;
  while (n && StyleSheet.flatten(n.props.style)?.position !== "absolute") n = n.parent;
  return n;
};
const bottom = () => StyleSheet.flatten(box()?.props.style).bottom as number;
const top = () => StyleSheet.flatten(box()?.props.style).top as number;
const pending: (() => void)[] = [];
let late = false;

beforeEach(() => {
  [mockShell, late, stop.top, row.top, row.height] = ["bottom", false, 0, 0, 0];
  pending.length = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    const answer = () => (this.props?.testID === "durdur" ? (cb as Measure)(16, stop.top, 352, stop.height)
      : this.props?.testID === "satir" ? (cb as Measure)(16, row.top, 352, row.height)
      : StyleSheet.flatten(this.props?.style)?.position === "absolute" ? (cb as Measure)(0, top() ?? WINDOW - bottom() - HEIGHT, 390, HEIGHT)
      : (cb as Measure)(16, question.top, 352, question.height));
    if (late) pending.push(answer); else answer();
  });
  u = render(<ToastProvider><ApprovalDialogProvider><Reader /><Stop /><Row drawn /></ApprovalDialogProvider></ToastProvider>);
});
afterEach(() => jest.restoreAllMocks());
const open = async (text: string) => { message = text; await act(async () => void show(text)); };
const layout = () => act(async () => { fireEvent(box()!, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: HEIGHT } } }); });

it("KRİTİK: ileti sayfanın durdurma düğmesine denk gelirse üstüne çıkar; düğme uzaktaysa yerinde kalır; sonraki ileti yeniden ölçer", async () => {
  await open("yerinde");
  const usual = bottom();
  stop.top = WINDOW - usual - HEIGHT;
  await open("Çıkmak için bir kez daha basın");
  expect(WINDOW - bottom()).toBe(stop.top - STOP_BAR_GAP);
  await layout();
  expect(WINDOW - bottom()).toBe(stop.top - STOP_BAR_GAP);
  stop.top = 100;
  await open("Kaydedildi");
  expect(bottom()).toBe(usual);
});

it("göz R2-6: ileti sonucun karar düğmelerini örtmez, üstlerine çıkar; satır sökülünce yerinde kalır", async () => {
  await open("yerinde");
  const usual = bottom();
  [row.top, row.height] = [WINDOW - usual - HEIGHT + 30, 48];
  await open("Raporlar klasörüne kaydedildi");
  expect(WINDOW - bottom()).toBe(row.top - STOP_BAR_GAP);
  u.rerender(<ToastProvider><ApprovalDialogProvider><Reader /><Stop /><Row drawn={false} /></ApprovalDialogProvider></ToastProvider>);
  await open("Kaydedildi");
  expect(bottom()).toBe(usual);
});

it("göz R2-6: pencere açıkken ileti başlığın altında başlar; yer yoksa üstte kalır", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  let close = () => {};
  await act(async () => { close = openWindow({}); });
  await open("yerinde");
  const usual = top();
  [row.top, row.height] = [10, 56];
  await open("Kamera 0 seçildi");
  expect(top()).toBe(10 + 56 + STOP_BAR_GAP);
  await layout();
  expect(top()).toBe(10 + 56 + STOP_BAR_GAP); // yeniden ölçülünce oynamaz
  row.height = WINDOW / 2;
  await open("Kaydedildi");
  expect(top()).toBe(usual);
  await act(async () => close());
});

it("geç gelen ölçü: ileti değiştiyse eskisinin ölçüsü yenisini kaydırmaz", async () => {
  await open("yerinde");
  const usual = bottom();
  stop.top = WINDOW - usual - HEIGHT;
  late = true;
  await open("ilk");
  stop.top = 100;
  late = false;
  await open("ikinci");
  await act(async () => pending.forEach((answer) => answer()));
  expect(bottom()).toBe(usual);
});

it("bilgisayarda ileti üst çubuktadır, ölçülmez", async () => {
  mockShell = "sidebar";
  const measured = (View as unknown as { prototype: { measureInWindow: jest.Mock } }).prototype.measureInWindow.mockClear();
  await open("Kaydedildi");
  expect(bottom()).toBeUndefined();
  expect(measured).not.toHaveBeenCalled();
});

it("KRİTİK: ileti silme sorusunun düğmelerini örtmez, soru ileti dururken açılsa da: ekranın üstüne geçer; soru kapanınca yerine döner", async () => {
  jest.replaceProperty(Platform, "OS", "android"); // iPhone'da soru sistemin kendi penceresidir
  await open("Tüm bobinler durduruldu");
  const usual = bottom();
  let answer: Promise<boolean> | undefined;
  await act(async () => { answer = platformConfirm("Hastayı sil", "Pamuk silinsin mi?", undefined, { tehlikeli: true }); });
  expect([bottom(), StyleSheet.flatten(box()?.props.style).top]).toEqual([undefined, 30 + STOP_BAR_GAP]);
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); }); // soru ilk 0,4 sn basış almaz
  await act(async () => { fireEvent.press(u.getByTestId("onay-penceresi-vazgec")); });
  await expect(answer).resolves.toBe(false);
  await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
  await open("Kaydedildi");
  expect(bottom()).toBe(usual);
});
