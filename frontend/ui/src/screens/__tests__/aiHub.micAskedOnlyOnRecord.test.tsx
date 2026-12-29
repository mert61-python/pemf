// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-5 — web'de ses bölümü açılınca tarayıcı mikrofon iznini hemen istiyordu; neden istendiği yazmıyordu. `expo-audio`nun web kolunda
 * izin durumu SORGUSU, durum "sorulacak" ya da bilinmiyorsa izin İSTEĞİNE dönüyor. Web'de durum yalnız okunur; istek "Kaydı başlat"tadır.
 * Gerçek: ekran, izin satırı, `expo-audio`nun web kodu. Sahte: tarayıcı (`navigator`), ağ.
 */
let mockMode: "veterinarian" | "pet_owner" = "pet_owner";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})), platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Pamuk" } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, jest.fn()] }));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" } }));
const mockRecord = jest.fn();
jest.mock("expo-audio", () => {
  const web = jest.requireActual("expo-audio/build/AudioModule.web");
  return {
    getRecordingPermissionsAsync: web.getRecordingPermissionsAsync, requestRecordingPermissionsAsync: web.requestRecordingPermissionsAsync,
    useAudioRecorder: () => ({ record: mockRecord, stop: jest.fn(), uri: null, prepareToRecordAsync: jest.fn(async () => undefined) }),
    RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(async () => undefined),
  };
});

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import i18n from "i18next";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { actionButton, openSection } from "./aiHubNavigation";

const REASON = "izin-nedeni-mikrofon";
const getUserMedia = jest.fn(async () => ({ getTracks: () => [{ stop: jest.fn() }] }));
/** Tarayıcı: `state` mikrofon izninin durumu; `null` = izin sorgusu olmayan tarayıcı; `"hata"` = sorgu "microphone" adını tanımıyor. */
const browser = (state: "granted" | "prompt" | "denied" | "hata" | null) => {
  const query = jest.fn(async (_: { name: string }) => { if (state === "hata") throw new TypeError("not a valid enum value"); return { state }; });
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: { mediaDevices: { getUserMedia }, ...(state === null ? {} : { permissions: { query } }) } });
  return query;
};
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
beforeEach(() => { jest.clearAllMocks(); jest.replaceProperty(Platform, "OS", "web"); });
afterEach(() => {
  jest.restoreAllMocks();
  if (realNavigator) Object.defineProperty(globalThis, "navigator", realNavigator); else delete (globalThis as { navigator?: unknown }).navigator;
});

const open = async (mode: typeof mockMode) => {
  mockMode = mode;
  const u = render(<AiHubScreen />);
  await act(async () => {});
  if (mode === "pet_owner") await act(async () => { openSection(u, "ses"); });
  else await act(async () => { fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]); });
  return u;
};

describe.each([["Miyavlaması ne anlatıyor?", "pet_owner"], ["Kedi Sesi", "veterinarian"]] as const)("%s", (_ad, mode) => {
  it.each([["sorulacak", "prompt"], ["reddedilmiş", "denied"], ["sorgu hata veriyor", "hata"], ["sorgu yok", null]] as const)(
    "KRİTİK: bölüm açılınca tarayıcıdan izin istenmez, neden istendiği yazar (%s)", async (_durum, state) => {
      const query = browser(state);
      await open(mode);
      expect(getUserMedia).not.toHaveBeenCalled();
      expect(screen.queryByTestId(REASON) !== null).toBe(true);
      if (state !== null) expect(query).toHaveBeenCalledWith({ name: "microphone" });
    });

  it("izin zaten verilmişse neden satırı yok, istek de yok", async () => {
    browser("granted");
    await open(mode);
    expect([getUserMedia.mock.calls.length, screen.queryByTestId(REASON) !== null]).toEqual([0, false]);
  });

  it("KRİTİK: izin 'Kaydı başlat'a basınca istenir ve kayıt başlar", async () => {
    browser("prompt");
    const u = await open(mode);
    expect(getUserMedia).not.toHaveBeenCalled();
    await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(mockRecord).toHaveBeenCalledTimes(1);
  });
});

it.each([["pet_owner", "ai.ses.sesiAnalizEt"], ["veterinarian", "ai.fgs.analiziBaslat"]] as const)("kayıt dosyası oluşmadıysa değerlendirme düğmesi pasif kalır (%s)", async (mode, label) => {
  browser("granted");
  const u = await open(mode);
  await act(async () => { fireEvent.press(u.getByText("Kaydı başlat")); });
  await act(async () => { fireEvent.press(u.getByText(i18n.t("ai.ses.durdur"))); });
  expect(u.getByText("Kaydı başlat")).toBeTruthy();
  expect(actionButton(u, i18n.t(label)).props.accessibilityState?.disabled).toBe(true);
});
