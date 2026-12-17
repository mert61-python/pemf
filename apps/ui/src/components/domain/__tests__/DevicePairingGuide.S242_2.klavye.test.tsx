// Author: mertaygn, cglrgrkn
/**
 * S-242.2 (saha 11-12 + tezgâh 15-12 TE-14 h — S23 Ultra, Android 16, Samsung klavye): eşleştirme rehberinde ("Cihaza bağlanın") klavye kod
 * alanını ve "Cihaza Bağlan" düğmesini ÖRTÜYORDU. Uygulama edge-to-edge (Android 11+): Modal penceresi klavyeyle daralmaz.
 * SÖZLEŞME (düzen): sayfa KeyboardAvoidingView içinde ve davranışı normal ekranlarla AYNI tek kaynak (`KAV_BEHAVIOR_PENCERE`; jest = iOS →
 * "padding"); kod alanı odaklanınca ve klavye açıldığında (alan odaktayken) gövde SONA kaydırılır (alan + düğme görünür); alan odakta
 * değilken klavye olayı kaydırmaz; rehber kapanınca abonelik kalkar. Gerçek cihaz (adb) doğrulaması → [KOORDİNATÖR] (R5 sonrası).
 */
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));

import React from "react";
import { Keyboard, KeyboardAvoidingView, ScrollView } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";
import { KAV_BEHAVIOR_PENCERE } from "@/hooks/useKeyboard";

type Dinleyici = () => void;
let dinleyiciler: Record<string, Dinleyici[]> = {};
let kaldirilan: Record<string, number> = {};
beforeEach(() => {
  dinleyiciler = {};
  kaldirilan = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((olay: string, d: Dinleyici) => {
    (dinleyiciler[olay] ||= []).push(d);
    return { remove: () => { kaldirilan[olay] = (kaldirilan[olay] || 0) + 1; } };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const klavyeAcildi = () => act(() => (dinleyiciler.keyboardDidShow || []).forEach((d) => d()));

it("KRİTİK S-242.2: sayfa KeyboardAvoidingView içinde, davranış tek kaynak (iOS / Android 11+ 'padding')", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  const kav = u.UNSAFE_getByType(KeyboardAvoidingView);
  expect(kav.props.testID).toBe("eslesme-rehberi-klavye");
  expect(kav.props.behavior).toBe(KAV_BEHAVIOR_PENCERE);
  expect(KAV_BEHAVIOR_PENCERE).toBe("padding"); // jest = iOS; Android API ≥ 30 aynı (useKeyboard tek kaynak)
  // kod alanı ve "Cihaza Bağlan" KAV'ın İÇİNDE (klavye itince onlar da kalkar)
  expect(u.getByTestId("eslesme-rehberi-kod")).toBeTruthy();
  expect(u.UNSAFE_getAllByType(ScrollView).length).toBeGreaterThan(0);
});

it("KRİTİK S-242.2: kod alanı odaklanınca ve klavye açılınca gövde SONA kaydırılır; odak yokken klavye kaydırmaz", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  const kaydirici = u.UNSAFE_getByType(ScrollView).instance as { scrollToEnd: jest.Mock };
  kaydirici.scrollToEnd.mockClear();
  await klavyeAcildi();
  expect(kaydirici.scrollToEnd).not.toHaveBeenCalled(); // alan odakta değil
  fireEvent(u.getByTestId("eslesme-rehberi-kod"), "focus");
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(1);
  await klavyeAcildi(); // klavye odaktan SONRA açılır (Android) → yine sona
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
  expect(kaydirici.scrollToEnd).toHaveBeenLastCalledWith({ animated: true });
  fireEvent(u.getByTestId("eslesme-rehberi-kod"), "blur");
  await klavyeAcildi();
  expect(kaydirici.scrollToEnd).toHaveBeenCalledTimes(2);
});

it("S-242.2: rehber kapalıyken klavye dinlenmez; kapanınca abonelik kalkar", async () => {
  const u = render(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  expect(dinleyiciler.keyboardDidShow).toBeUndefined();
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(dinleyiciler.keyboardDidShow).toHaveLength(1);
  u.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
  await act(async () => {});
  expect(kaldirilan.keyboardDidShow).toBe(1); // (KAV'ın kendi abonelikleri ayrı olaylarda)
});
