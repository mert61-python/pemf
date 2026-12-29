// Author: mertaygn, cglrgrkn
/**
 * UX-029 (istem 136B G5-AI): FGS panelinde iki işlevsiz düğme ("Otonom Biofeedback" anahtarı + "Kuyruklu · Pro+ anlık" rozeti)
 * hekimin kafasını karıştırıyordu. Bu sürümde GİZLİ (bayrak `config/fgsAutonomous.ts`, varsayılan false). Analiz düğmeleri yerinde.
 * Park edilmiş davranışın testleri (aiHubFgsAutoGallery.A19, aiHubAutoApprovalGate, KP4, I18N.P1) bayrağı açarak koşar.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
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
import { fireEvent, render } from "@testing-library/react-native";

import { AiHubScreen } from "@/screens/AiHubScreen";

describe("UX-029 — FGS panelinde işlevsiz iki düğme gizli", () => {
  it("Yüz Ağrısı (FGS) açılınca 'Otonom Biofeedback' anahtarı ve 'Kuyruklu · Pro+ anlık' rozeti YOK; analiz düğmesi VAR", () => {
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Yüz Ağrısı (FGS)")[0]);
    expect(u.queryAllByRole("switch")).toHaveLength(0);
    expect(u.queryByText(/Otonom Biofeedback/)).toBeNull();
    expect(u.queryByText(/Kuyruklu/)).toBeNull();
    expect(u.queryByText(/Pro\+ anlık/)).toBeNull();
    expect(u.queryAllByText("Değerlendir").length + u.queryAllByText(/Analiz et/i).length).toBeGreaterThan(0);
  });
});
