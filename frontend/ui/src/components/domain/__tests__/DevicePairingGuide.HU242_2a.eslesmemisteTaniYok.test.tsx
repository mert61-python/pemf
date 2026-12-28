// Author: mertaygn, cglrgrkn
/**
 * HU-242.2 (a) (Y538 · LE2-2): bulutta kaydı olan cihazdan eşleşmesi kaldırılan telefonda rehber "Cihaz şu an çevrimdışı görünüyor"
 * kutusunu da gösteriyordu — cihaz AÇIK (401 / 403 verdi), eksik olan kod. SÖZLEŞME: rehber "eşleştirilmemiş" nedeniyle açıldıysa ağ
 * tanısı KOŞMAZ, kutu YOK; nedensiz (bağlantı kurulamadı) açılışta tanı + kutu AYNEN. GERÇEK: rehber + `agTanisi.taniMesaji`; sahte
 * yalnız tanının ağ ölçümü (`agTanisiYap` sonucu).
 */
const mockTani = jest.fn(async () => ({ durum: "cihaz_kapali" }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "m"), KOD_MAX_UZUNLUK: 8 }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: false }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({
  ...jest.requireActual("@/services/agTanisi"),
  agTanisiYap: () => mockTani(),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

beforeEach(() => mockTani.mockClear());

it("KRİTİK HU-242.2 (a): eşleşmemiş nedenle açılış → ağ tanısı KOŞMAZ, 'çevrimdışı görünüyor' kutusu YOK", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(mockTani).not.toHaveBeenCalled();
  expect(u.queryByTestId("tani-kutusu")).toBeNull();
  expect(u.queryByText(/çevrimdışı görünüyor/)).toBeNull();
});

it("KARŞIT: nedensiz (bağlantı kurulamadı) açılışta tanı koşar ve kutu AYNEN görünür", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(mockTani).toHaveBeenCalledTimes(1);
  expect(u.getByTestId("tani-kutusu")).toBeTruthy();
  expect(u.getByText("Cihaz şu an çevrimdışı görünüyor")).toBeTruthy();
});
