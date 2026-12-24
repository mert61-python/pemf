// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 (Y703) — Ayarlar › Yedek "Yedek al / geri yükle" penceresi (E:G5b-5, SHP-8 c) native'de sürüş sırasında ACİL DURDUR'u ÖRTMEZ.
 * Bugün pencereyi açan satır yalnız web'de çizilir (`Platform.OS === "web"`); koruma o koşul ileride gevşese de tutsun diye pencerenin
 * KENDİSİNDE. Burada satır web kipinde basılır, sonra kip native'e döner ve sürüş başlar.
 */
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false, userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: false, snapshot: mockSnap, donanimBelirsiz: false }) }));
jest.mock("@/services/moduller", () => ({ ...jest.requireActual("@/services/moduller"), useModulSuruyor: () => false }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ ...jest.requireActual("@/services/toastBridge"), emitToast: (...a: unknown[]) => mockToast(...a) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Platform } from "react-native";

import { SettingsScreen } from "@/screens/SettingsScreen";

const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const asilOS = Platform.OS;
afterEach(() => { Object.defineProperty(Platform, "OS", { value: asilOS, configurable: true, writable: true }); });

it("KRİTİK (sıra): taşıma penceresi AÇIKKEN sürüş başlarsa kapanır, neden söylenir; bitince kendiliğinden açılmaz", async () => {
  mockSnap = BOSTA;
  Object.defineProperty(Platform, "OS", { value: "web", configurable: true, writable: true });
  const e = render(<SettingsScreen baslangicBolumu="yedek" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(e.getByTestId("veri-tasima-ac")); });
  expect(e.queryByTestId("veri-tasima-govde")).not.toBeNull();
  mockSnap = { ...BOSTA, coils: [{ id: 1, running: true }] };
  e.rerender(<SettingsScreen baslangicBolumu="yedek" />);
  await act(async () => {});
  expect(e.queryByTestId("veri-tasima-govde")).not.toBeNull(); // web: pencere kalır (kabuğun ACİL DURDUR'u üstte, D1.E05)
  Object.defineProperty(Platform, "OS", { value: asilOS, configurable: true, writable: true });
  e.rerender(<SettingsScreen baslangicBolumu="yedek" />);
  await act(async () => {});
  expect(e.queryByTestId("veri-tasima-govde")).toBeNull();
  expect(mockToast).toHaveBeenCalledWith(i18n.t("guvenlik.pencere.surusteKapali"), "info");
  mockSnap = BOSTA;
  e.rerender(<SettingsScreen baslangicBolumu="yedek" />);
  await act(async () => {});
  expect(e.queryByTestId("veri-tasima-govde")).toBeNull();
});
