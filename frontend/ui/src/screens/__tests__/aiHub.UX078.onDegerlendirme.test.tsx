// Author: mertaygn, cglrgrkn
/**
 * UX-078 (istem 136B G5-AI; ai.json kolu — LİSTE karar 8): "Teşhis" her yerdeydi ("Akıllı Teşhis Asistanı", "Teşhis Et",
 * "Teşhisi Başlat", "Tanı Modülleri") ama uyarı "ön değerlendirmedir, kesin tanı değildir" diyordu. Karar 8: "Yapay zekâ ile ön
 * değerlendirme", düğme "Değerlendir". Menü adı ("Yapay zekâ" / ev sahibinde "Kedim") kabuk.json'da — A:G5-K.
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
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

afterEach(async () => {
  mockMode = "veterinarian";
  await act(async () => { await i18n.changeLanguage("tr"); });
});

describe("UX-078 — 'Teşhis' yerine 'Yapay zekâ ile ön değerlendirme'", () => {
  it("veteriner hub başlığı + hastalık düğmesi; 'Teşhis' / 'Tanı Modülleri' YOK", () => {
    const u = render(<AiHubScreen />);
    expect(u.queryByText("Yapay zekâ ile ön değerlendirme")).not.toBeNull();
    fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    expect(u.queryAllByText("Belirtileri değerlendir")).toHaveLength(1);
    expect(u.queryAllByText(/Teşhis|Tanı Modülleri/)).toHaveLength(0);
  });

  it("ev sahibi: başlık 'Yapay zekâ ile ön değerlendirme', düğme 'Değerlendir'; 'Akıllı Teşhis' YOK", () => {
    mockMode = "pet_owner";
    const u = render(<AiHubScreen />);
    expect(u.queryAllByText(/Yapay zekâ ile ön değerlendirme/).length).toBeGreaterThan(0);
    // foto kartının "Değerlendir" düğmesi fotoğraf seçilince görünür (E08 / D269 web testleri basar)
    expect(u.queryAllByText(/Teşhis/)).toHaveLength(0);
  });

  it("İngilizce: 'AI preliminary assessment' (K-4 sözlüğü, INC-B-7) + 'Evaluate'; 'Diagnos' YOK", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    expect(u.queryByText("AI preliminary assessment")).not.toBeNull();
    fireEvent.press(u.getAllByLabelText("Disease")[0]);
    expect(u.queryAllByText("Evaluate signs")).toHaveLength(1);
    expect(u.queryAllByText(/Diagnos/)).toHaveLength(0);
  });
});
