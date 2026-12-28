// Author: mertaygn, cglrgrkn
/**
 * UX-049 (istem 136B G5-AI): araştırma eklentisi yokken HER modül kartında mor "Eklenti" rozeti — kurulu mu, ücretli mi belli
 * değildi. SONRA: rozet "🔒 Kilitli" (kilitli olduğunu söyler; dokununca plan penceresi AYNEN), ızgaranın üstünde BİR kez açıklama
 * "Kilitli modüller Araştırma eklentisiyle açılır — bu hesapta kurulu değil". Eklenti varsa ikisi de YOK.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ moduleLockEnforced: true })), // DS-11: kilidi uygulayan sunucu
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
  useUserMode: () => ({ userMode: mockMode, hasAiHub: true }),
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
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  mockResearch = true;
  await act(async () => { await i18n.changeLanguage("tr"); });
});

describe("UX-049 — kilitli modül rozeti + tek açıklama", () => {
  it("eklenti yok → 'Eklenti' rozeti YOK; her kilitli kartta '🔒 Kilitli'; açıklama BİR kez", async () => {
    mockMode = "researcher";
    mockResearch = false;
    const u = render(<AiHubScreen />);
    await act(async () => {}); // kilit bilgisi geldi
    expect(u.queryAllByText("Eklenti")).toHaveLength(0);
    const kilitli = u.queryAllByText("Kilitli").length;
    expect(kilitli).toBeGreaterThan(1);
    expect(kilitli).toBe(u.queryAllByLabelText(/— araştırma eklentisi gerekli$/).length);
    expect(u.queryAllByTestId("eklenti-aciklama")).toHaveLength(1);
    expect(u.queryByTestId("eklenti-aciklama")?.props.children).toBe("🔒 Kilitli modüller Araştırma eklentisiyle açılır — bu hesapta kurulu değil. Ayrıntı için kilide dokunun.");
  });

  it("eklenti var → rozet de açıklama da YOK", () => {
    mockMode = "researcher";
    mockResearch = true;
    const u = render(<AiHubScreen />);
    expect(u.queryAllByText("Kilitli")).toHaveLength(0);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
  });

  it("veteriner profilinde (kilitli modül yok) açıklama YOK", () => {
    mockResearch = false;
    const u = render(<AiHubScreen />);
    expect(u.queryByTestId("eklenti-aciklama")).toBeNull();
  });

  it("İngilizce: '🔒 Locked'", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    mockMode = "researcher";
    mockResearch = false;
    const u = render(<AiHubScreen />);
    await act(async () => {}); // kilit bilgisi geldi
    expect(u.queryAllByText("Locked").length).toBeGreaterThan(1);
    expect(u.queryAllByText("Add-on")).toHaveLength(0);
  });
});
