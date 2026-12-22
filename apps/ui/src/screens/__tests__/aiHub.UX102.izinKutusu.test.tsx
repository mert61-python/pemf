// Author: mertaygn, cglrgrkn
/**
 * UX-102 + TEL-2 (istem 136B G5-AI): mikrofon reddinde yalnız 3 sn'lik tost, kamera reddinde (AI Pro) hiçbir şey; izin penceresinden
 * önce neden söylenmiyordu. SONRA: izin istenmeden önce tek satır NEDEN; reddedilince KALICI kutu + [Telefon ayarlarını aç]
 * (Linking.openSettings) + [Kapat]; aynı kalıp iki izin için. (AI Pro kolu: AiProPanel.TEL2.kameraIzni testi.)
 */
let mockMikrofon = false;
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
let mockResearch = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: mockResearch }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: 1, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
let mockKamera = false;
const mockKameraIste = jest.fn(async () => ({ granted: mockKamera }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: mockKamera }, mockKameraIste] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: mockMikrofon })),
}));

import React from "react";
import { Linking } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  mockMikrofon = false;
  mockKamera = false;
  jest.restoreAllMocks();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const KUTU = "izin-kutusu";

describe("UX-102 / TEL-2 — izin: önce neden, retçe kalıcı kutu + ayarlar", () => {
  it("Kedi Sesi: neden satırı; mikrofon reddi → kalıcı kutu; [Telefon ayarlarını aç] → openSettings; [Kapat] gizler", async () => {
    const ayar = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined as any);
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]);
    expect(u.queryByTestId("izin-nedeni-mikrofon")).not.toBeNull();
    expect(u.queryByTestId(KUTU)).toBeNull();
    await act(async () => { fireEvent.press(u.getByText("🎙 Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).not.toBeNull();
    expect(u.queryByText("Mikrofon izni verilmedi — kayıt alınamaz. Telefon ayarlarından bu uygulamaya mikrofon izni verin.")).not.toBeNull();
    fireEvent.press(u.getByText("Telefon ayarlarını aç"));
    expect(ayar).toHaveBeenCalledTimes(1);
    fireEvent.press(u.getByText("Kapat"));
    expect(u.queryByTestId(KUTU)).toBeNull();
  });

  it("mikrofon izni VARSA kutu açılmaz (sonraki denemede kutu kapanır)", async () => {
    mockMikrofon = true;
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Kedi Sesi")[0]);
    await act(async () => { fireEvent.press(u.getByText("🎙 Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).toBeNull();
  });

  it.each([["Yüz Ağrısı (FGS)"], ["Kedi Organ"]])("%s canlı kamera: neden satırı; kamera reddi → 'Kamera izni verilmedi …' kutusu", async (modul) => {
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText(modul)[0]);
    expect(u.queryByTestId("izin-nedeni-kamera")).not.toBeNull();
    const canli = u.getAllByText("Canlı Kamera"); // organda kartta iki canlı düğmesi (kart + modül) — sonuncusu modülün
    await act(async () => { fireEvent.press(canli[canli.length - 1]); });
    expect(u.queryByText("Kamera izni verilmedi — canlı görüntü alınamaz. Telefon ayarlarından bu uygulamaya kamera izni verin.")).not.toBeNull();
    expect(u.queryByText("Telefon ayarlarını aç")).not.toBeNull();
  });

  it("kamera izni VARSA neden satırı YOK", () => {
    mockKamera = true;
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Yüz Ağrısı (FGS)")[0]);
    expect(u.queryByTestId("izin-nedeni-kamera")).toBeNull();
  });

  it("araştırma: fantom / petri canlı (telefon kamerası) reddi → kutu", async () => {
    mockMode = "researcher";
    for (const modul of ["Fantom Tümör", "Petri Kuyu"]) {
      const u = render(<AiHubScreen />);
      fireEvent.press(u.getAllByLabelText(modul)[0]);
      expect(u.queryByTestId("izin-nedeni-kamera")).not.toBeNull();
      await act(async () => { fireEvent.press(u.getByText("Canlı Kamera")); });
      expect(u.queryByTestId(KUTU)).not.toBeNull();
      u.unmount();
    }
  });

  it("ev sahibi ses kartı: mikrofon reddi → kalıcı kutu", async () => {
    mockMode = "pet_owner";
    const u = render(<AiHubScreen />);
    expect(u.queryByTestId("izin-nedeni-mikrofon")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("🎙 Kaydı başlat")); });
    expect(u.queryByTestId(KUTU)).not.toBeNull();
  });
});
