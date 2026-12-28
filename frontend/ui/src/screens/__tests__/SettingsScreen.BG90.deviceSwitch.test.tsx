// Author: mertaygn, cglrgrkn
/**
 * BG90 · DA-57 — telefonda "Gelişmiş › Cihaz adresi" ile BAŞKA bir cihaza geçilince önceki cihazın hastası ve listeleri bırakılır; ekran yeniden
 * kurulduğu için sonuç bildirim olarak da söylenir. Aynı cihazın yeni adresinde hiçbir şey bırakılmaz.
 * GERÇEK: SettingsScreen, `config`, `deviceData`. SAHTE: sağlık denetimi (kimliği gerçeği gibi yazar), istek katmanı.
 */
const mockPost = jest.fn();
const mockToast = jest.fn();
const mockNever = () => new Promise(() => {});
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn(() => "") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(() => mockNever()), apiPost: (...a: unknown[]) => mockPost(...a), platformAlert: jest.fn(), platformConfirm: jest.fn(),
}));
let mockDeviceAtAddress = "";
jest.mock("@/services/discovery", () => ({
  checkHealth: async () => { await jest.requireActual("@/services/config").setStoredDeviceId(mockDeviceAtAddress); return true; },
  discoverBackend: jest.fn(() => mockNever()),
}));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));

import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";

import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig, updateServiceConfig } from "@/services/config";
import { deviceConnected, onDeviceDataForgotten } from "@/services/deviceData";

let forgotten: string[];
let stop: () => void;
beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockPost.mockResolvedValue({ status: "success" });
  updateServiceConfig("192.168.1.10");
  deviceConnected("PEMF-A");
  forgotten = [];
  stop = onDeviceDataForgotten(() => forgotten.push(serviceConfig.apiBaseUrl));
});
afterEach(() => stop());

async function press(button: string, device: string) {
  mockDeviceAtAddress = device;
  const u = render(<SettingsScreen baslangicBolumu="baglanti" />);
  await act(async () => {});
  fireEvent.press(u.getByTestId("baglanti-gelismis"));
  fireEvent.changeText(u.getByLabelText("Cihaz adresi"), "192.168.1.50");
  await act(async () => { fireEvent.press(u.getByText(button)); });
  await act(async () => {});
  return u;
}
const NEW_BASE = "http://192.168.1.50:8000/api";
const toasts = () => mockToast.mock.calls.map((c) => c[0]);

it("KRİTİK: 'Adresi kaydet' başka cihaza geçirince kayıtlar yeni adres uygulandıktan sonra bırakılır, sonuç bildirimle söylenir", async () => {
  await press("Adresi kaydet", "PEMF-B");
  expect(forgotten).toEqual([NEW_BASE]);
  expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("Adres kaydedildi"), "success");
});

it("KRİTİK: başka cihaz bu telefonu kabul etmediyse o da bildirimle söylenir", async () => {
  mockPost.mockResolvedValue({ status: "error" });
  await press("Adresi kaydet", "PEMF-B");
  expect(forgotten).toHaveLength(1);
  expect(mockToast).toHaveBeenCalledWith(expect.any(String), "error");
});

it("KRİTİK: 'Bağlantıyı Test Et' de aynı", async () => {
  await press("Bağlantıyı Test Et", "PEMF-B");
  expect(forgotten).toEqual([NEW_BASE]);
});

it("KARŞIT: aynı cihazın yeni adresinde hiçbir şey bırakılmaz, sonuç yalnız kutunun altında", async () => {
  const u = await press("Adresi kaydet", "PEMF-A");
  expect(u.getByText(/Adres kaydedildi/)).toBeTruthy();
  mockPost.mockResolvedValue({ status: "error" });
  await act(async () => { fireEvent.press(u.getByText("Adresi kaydet")); });
  expect(forgotten).toEqual([]);
  expect(toasts()).toEqual([]);
});
