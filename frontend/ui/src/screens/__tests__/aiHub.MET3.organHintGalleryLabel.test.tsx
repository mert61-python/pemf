// Author: mertaygn, cglrgrkn
/**
 * INC-B-33 / K-b27 MET-3 (R4a3-MET-3, istem 136B G5b-4a2). ÖLÇÜLEN (r243/b ab64dbc6): UX-074 masaüstünde (web) galeri düğmesini "Dosya seç"
 * yaptı; Kedi Organ ipucu ise hâlâ "• Galeriden Seç veya Fotoğraf Çek ile tek kare analiz edin" diyordu — ekranda olmayan düğmeyi anıyordu.
 * BG17: bilgisayarda "Fotoğraf Çek" düğmesi de yok → ipucu onu da anmaz.
 * SÖZLEŞME: ipucu düğmenin GERÇEK adını söyler (web "Dosya seç" · telefon "Galeriden Seç"), TR + EN.
 */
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
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  jest.restoreAllMocks();
  await act(async () => { await i18n.changeLanguage("tr"); });
});

const IPUCU_WEB_TR = "• Dosya seç ile tek kare analiz edin";
const IPUCU_TEL_TR = "• Galeriden Seç veya Fotoğraf Çek ile tek kare analiz edin";

/** Kedi Organ'ı açar; ipucu satırı iç içe Text (Trans `kalin`) — getByText birleşik metinle eşler. */
function organAc(u: ReturnType<typeof render>): void {
  fireEvent.press(u.getAllByLabelText(i18n.t("ai.modul.kediOrgan.ad"))[0]);
}

describe("MET-3 — Kedi Organ ipucu galeri düğmesinin gerçek adını söyler", () => {
  it("KRİTİK web (masaüstü): ipucu 'Dosya seç' der — 'Galeriden Seç' YOK", () => {
    jest.replaceProperty(Platform, "OS", "web");
    const u = render(<AiHubScreen />);
    organAc(u);
    expect(u.queryAllByText(IPUCU_WEB_TR)).toHaveLength(1);
    expect(u.queryAllByText(/Galeriden Seç/)).toHaveLength(0);
    expect(u.queryAllByText("Dosya seç").length).toBeGreaterThan(0); // düğme ile aynı ad
  });

  it("KARŞIT telefon: ipucu 'Galeriden Seç' der (düğme adı)", () => {
    const u = render(<AiHubScreen />);
    organAc(u);
    expect(u.queryAllByText(IPUCU_TEL_TR)).toHaveLength(1);
    expect(u.queryAllByText(IPUCU_WEB_TR)).toHaveLength(0);
  });

  it("İngilizce web: 'Choose file' — 'Choose from Gallery' YOK", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    organAc(u);
    expect(u.queryAllByText("• Analyze a single frame with Choose file")).toHaveLength(1);
    expect(u.queryAllByText(/Choose from Gallery/)).toHaveLength(0);
  });
});
