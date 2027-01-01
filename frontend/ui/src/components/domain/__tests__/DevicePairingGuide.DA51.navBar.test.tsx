// Author: mertaygn, cglrgrkn
/** DA-51 (INC-A-80) — eşleştirme penceresinin son iki satırı telefonun gezinme çubuğunun altında kalıyordu (klavye kapalıyken). */
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/netDiag", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
const mockBar = jest.fn();
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: (p: object) => { mockBar(p); return null; } }));

import React from "react";
import { Keyboard, Modal, StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

/** Parmağın olayı: yeri ve ekrandaki parmaklar (`TapGuardLayer` okur). */
const FINGER = { target: null, nativeEvent: { touches: [{}], pageX: 10, pageY: 10 } };
type Listener = (e?: object) => void;
const listeners: Record<string, Listener[]> = {};
beforeEach(() => {
  jest.spyOn(Keyboard, "addListener").mockImplementation(((name: string, f: Listener) => {
    (listeners[name] ||= []).push(f);
    return { remove: jest.fn() };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

it("KRİTİK SIRA: sayfa gezinme çubuğunun üstünde biter; klavye açılınca pay kalkar, kapanınca döner; ACİL DURDUR'un yeri eklenir", async () => {
  const u = render(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
  await act(async () => {});
  const space = () => {
    let d = u.getByTestId("eslesme-rehberi-kaydirici").parent;
    while (d && StyleSheet.flatten(d.props.style)?.maxHeight === undefined) d = d.parent;
    return StyleSheet.flatten(d!.props.style).paddingBottom;
  };
  expect(space()).toBe(48);
  act(() => mockBar.mock.lastCall![0].onHeight(70));
  expect(space()).toBe(118);
  act(() => listeners.keyboardWillShow.forEach((f) => f({ endCoordinates: { height: 300 } })));
  expect(space()).toBe(70);
  act(() => listeners.keyboardWillHide.forEach((f) => f()));
  expect(space()).toBe(118);
});

it("İNC K-2: eşleştirme rehberi beklerken Esc / geri tuşu kapatma işini yinelemez", async () => {
  const close = jest.fn();
  const u = render(<DevicePairingGuide visible onClose={close} />);
  await act(async () => {});
  const back = () => act(() => { u.UNSAFE_getByType(Modal).props.onRequestClose?.(); });
  back();
  expect(close).toHaveBeenCalledTimes(1);
  fireEvent(u.getByTestId("eslesme-rehberi-klavye"), "touchStart", FINGER);
  u.rerender(<DevicePairingGuide visible={false} onClose={close} />);
  back();
  expect(close).toHaveBeenCalledTimes(1);
});
