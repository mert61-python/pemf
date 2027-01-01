/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * YT-24: ACİL DURDUR'dan sonraki iki saniyede «Kilidi aç» soluktur ve basılmaz, ama bilgisayarda ekran okuyucuya açık düğme gibi bildiriliyordu:
 * react-native-web'in `Pressable`'ı `aria-disabled`ı kendi değeriyle eziyor. Gerçek DOM özniteliği ölçülür.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockConfirm = jest.fn(async () => true);
let mockAnswer: (v: unknown) => void = () => undefined;
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(() => new Promise((done) => { mockAnswer = done; })), platformConfirm: () => mockConfirm(), platformAlert: jest.fn(),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
let mockLatch: object | undefined;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { estopMandali: mockLatch } }) }));

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EstopLatchBand, PANIC_MS } from "@/components/ui/EstopLatchBand";
import { countEmergencyStop } from "@/services/emergencyStopCount";

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  jest.useFakeTimers();
  mockLatch = { aktif: true, neden: "manual" };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); jest.useRealTimers(); });
const button = () => host.querySelector<HTMLElement>('[data-testid="estop-mandal-kilidi-ac"]')!;
const inactive = () => button().getAttribute("aria-disabled") === "true";
const press = () => act(async () => { button().click(); });
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

it("KRİTİK: beklerken pasif işaretlidir ve basış süreyi uzatır; süre dolunca işaret kalkar, basış kilidi açmaya sorar", async () => {
  countEmergencyStop();
  act(() => root.render(<EstopLatchBand />));
  expect(inactive()).toBe(true);
  await wait(PANIC_MS - 500);
  await press();
  await wait(600);
  expect([inactive(), mockConfirm.mock.calls.length]).toEqual([true, 0]);
  await wait(PANIC_MS);
  expect(inactive()).toBe(false);
  await press();
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  expect(inactive()).toBe(true); // istek sürerken: kütüphanenin kendi işareti
  await act(async () => { mockAnswer({ status: "success" }); });
  expect(inactive()).toBe(false);
});

it("KARŞIT: kilit yokken düğme de yok, hata çıkmaz", () => {
  mockLatch = undefined;
  countEmergencyStop();
  act(() => root.render(<EstopLatchBand />));
  expect(host.innerHTML).toBe("");
});
