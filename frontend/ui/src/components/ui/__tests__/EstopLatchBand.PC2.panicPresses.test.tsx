// Author: mertaygn, cglrgrkn
/**
 * Göz bulgusu PC 2 · HASTA GÜVENLİĞİ: ACİL DURDUR'a basınca kilit kutusu açılıyor, «Kilidi aç» tam ACİL DURDUR'un eski yerine geliyordu; panikle art
 * arda basan kilidi açmaya basıyordu. Son ACİL DURDUR'dan `PANIC_MS` geçene dek düğme basış almaz, basıldıkça süre uzar. Bilgisayarda düğme yazının
 * sağındadır. Telefonda kutu kısadır, yazının tamamı dokununca açılır (TEL 5).
 */
const mockConfirm = jest.fn(async () => false);
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(), platformConfirm: () => mockConfirm(), platformAlert: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
let mockLatch: object | undefined;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { estopMandali: mockLatch } }) }));
let mockPhone = true;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockPhone ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { EstopLatchBand, PANIC_MS } from "@/components/ui/EstopLatchBand";
import { countEmergencyStop } from "@/services/emergencyStopCount";

const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const button = () => screen.getByTestId("estop-mandal-kilidi-ac");
const press = () => act(async () => { fireEvent.press(button()); });
const closed = () => button().props.accessibilityState.disabled === true;
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Record<string, unknown>;

let hour = 0;
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(Date.now() + ++hour * 3_600_000); // önceki testin basışı uzakta kalsın
  mockConfirm.mockClear();
  [mockLatch, mockPhone] = [{ aktif: true, neden: "manual" }, true];
});
afterEach(() => jest.useRealTimers());

it("KRİTİK: ACİL DURDUR'un ardından art arda basışlar kilidi açmaya sormaz; basıldıkça uzar, durunca düğme çalışır", async () => {
  countEmergencyStop();
  await wait(200);
  render(<EstopLatchBand />);
  expect(closed()).toBe(true);
  for (let i = 0; i < 8; i++) {
    await press();
    await wait(400);
  }
  expect(mockConfirm).not.toHaveBeenCalled();
  await wait(PANIC_MS - 401);
  expect(closed()).toBe(true);
  await wait(1);
  expect(closed()).toBe(false);
  await press();
  expect(mockConfirm).toHaveBeenCalledTimes(1);
});

it("KRİTİK: kutu açıkken yeniden ACİL DURDUR'a basılırsa düğme yine bekler", async () => {
  render(<EstopLatchBand />);
  expect(closed()).toBe(false);
  countEmergencyStop();
  await press();
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(closed()).toBe(true);
});

it("KARŞIT: bu ekrandan basılmamış kilitte (kablo, başka cihaz) ve bilgisayarın saati geri alınınca düğme beklemez", async () => {
  const first = render(<EstopLatchBand />);
  await press();
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  first.unmount();
  countEmergencyStop();
  jest.setSystemTime(Date.now() - 60_000);
  render(<EstopLatchBand />);
  expect(closed()).toBe(false);
});

it("bilgisayarda düğme yazının sağında, telefonda altında; telefonda yazı iki satır, dokununca tamamı", async () => {
  const phone = render(<EstopLatchBand />);
  expect(style("estop-mandal-kutusu").flexDirection).toBe("column");
  const body = screen.getByText(/^Neden: ACİL DURDUR düğmesi/);
  expect(body.props.numberOfLines).toBe(2);
  await act(async () => { fireEvent.press(body); });
  expect(screen.getByText(/^Neden: ACİL DURDUR düğmesi/).props.numberOfLines).toBeUndefined();
  phone.unmount();
  mockPhone = false;
  render(<EstopLatchBand />);
  expect(style("estop-mandal-kutusu").flexDirection).toBe("row");
  expect(style("estop-mandal-kilidi-ac").alignSelf).toBe("center");
  const around = () => StyleSheet.flatten(screen.getByTestId("estop-mandal-kutusu").parent!.parent!.props.style) as object | undefined;
  expect(around() ?? {}).not.toHaveProperty("scrollbarGutter"); // telefon uygulamasında kaydırma çubuğu yer kaplamaz
  expect(Number(style("estop-mandal-kilidi-ac").minHeight)).toBeGreaterThanOrEqual(44);
  expect(screen.getByText(/^Neden: ACİL DURDUR düğmesi/).props.numberOfLines).toBeUndefined();
});
