// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 147) — telefon "Cihaza bağlanın" yaprağı: önce karekod, altında "ya da kodu elle yazın" ve kod kutusu; tarayıcıda karekod
 * okunamaz → düğme ve ayraç yazılmaz, yalnız kod kutusu kalır. Boş kutuda klavyenin "Git" tuşu istek göndermez.
 */
const mockPair = jest.fn();
jest.mock("@/services/pairing", () => ({ cihazaBaglan: (...a: unknown[]) => mockPair(...a), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({ agTanisiYap: async () => ({ durum: "bilinmiyor" }), taniMesaji: () => null }));

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

const OS = Platform.OS;
afterEach(() => { Platform.OS = OS; });
const open = async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  return u;
};
const texts = ["Karekodu okut", "ya da kodu elle yazın", "Kodu buraya girin"];

it("telefon: karekod → ayraç → kod kutusu sırasıyla", async () => {
  const tree = JSON.stringify((await open()).toJSON());
  const order = texts.map((x) => tree.indexOf(JSON.stringify(x)));
  expect(order.every((i) => i > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

it("tarayıcı: karekod düğmesi ve ayracı yok, kod kutusu var", async () => {
  Platform.OS = "web";
  const u = await open();
  expect(texts.map((x) => u.queryAllByText(x).length)).toEqual([0, 0, 1]);
});

it("boş kutuda 'Git' tuşu istek göndermez", async () => {
  const u = await open();
  await act(async () => void fireEvent(u.getByTestId("eslesme-rehberi-kod"), "submitEditing"));
  expect(mockPair).not.toHaveBeenCalled();
});
