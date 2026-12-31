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
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { STOP_BAR_GAP } from "@/components/ui/stopBarPlacement";
import { platformConfirm } from "@/services/apiClient";

type Measure = (x: number, y: number, w: number, h: number) => void;
let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
function Stop() {
  const ref = useRef<View>(null);
  return <><View ref={ref} testID="durdur" /><KendiDurdurmaIsareti hedef={ref} /></>;
}

/** Pencere 844 px; iletinin üstü bulunduğu `bottom`dan hesaplanır, düğmeninki sabit. */
const WINDOW = 844;
const HEIGHT = 60;
const stop = { top: 0, height: 62 };
const row = { top: 0, height: 48 };
let u: ReturnType<typeof render>;
let message = "";
const box = () => {
  let n = u.getByText(message).parent;
  while (n && StyleSheet.flatten(n.props.style)?.position !== "absolute") n = n.parent;
  return n;
};
const bottom = () => StyleSheet.flatten(box()?.props.style).bottom as number;
const pending: (() => void)[] = [];
let late = false;

beforeEach(() => {
  [mockShell, late, stop.top] = ["bottom", false, 0];
  pending.length = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  jest.spyOn((View as any).prototype, "measureInWindow").mockImplementation(function (this: any, cb: unknown) {
    const answers = StyleSheet.flatten(this.props?.style)?.justifyContent === "flex-end"; // sorunun düğme satırı
    const answer = () => (this.props?.testID === "durdur" ? (cb as Measure)(16, stop.top, 352, stop.height)
      : answers ? (cb as Measure)(20, row.top, 350, row.height) : (cb as Measure)(0, WINDOW - bottom() - HEIGHT, 390, HEIGHT));
    if (late) pending.push(answer); else answer();
  });
  row.top = 0;
  u = render(<ToastProvider><ApprovalDialogProvider><Reader /><Stop /></ApprovalDialogProvider></ToastProvider>);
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

it("KRİTİK: çok kısa pencerede ileti silme sorusunun düğmelerini örtmez; soru ileti dururken açılsa da; soru kapanınca ileti yerine döner", async () => {
  jest.replaceProperty(Platform, "OS", "android"); // iPhone'da soru sistemin kendi penceresidir
  await open("Tüm bobinler durduruldu");
  const usual = bottom();
  row.top = WINDOW - usual - HEIGHT;
  let answer: Promise<boolean> | undefined;
  await act(async () => { answer = platformConfirm("Hastayı sil", "Pamuk silinsin mi?", undefined, { tehlikeli: true }); });
  expect(WINDOW - bottom()).toBe(row.top - STOP_BAR_GAP);
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); }); // soru ilk 0,4 sn basış almaz
  await act(async () => { fireEvent.press(u.getByTestId("onay-penceresi-vazgec")); });
  await expect(answer).resolves.toBe(false);
  await act(async () => { await new Promise((r) => setTimeout(r, 550)); });
  await open("Kaydedildi");
  expect(bottom()).toBe(usual);
});
