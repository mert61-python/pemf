// Author: mertaygn, cglrgrkn
/**
 * SHP-14 k (istem 136B G5-AI): hekime teknik model adları — "YOLO-pose ile yüz ağrı skoru", "XGBoost ile hastalık tahmini",
 * "YOLOv8-seg", "GhostNetV2", "Grad-CAM" — sade açıklamaya döndü. Veteriner profilinde modül listesi + açılan görsel / ses /
 * hastalık modüllerinde (görünen metin + erişilebilirlik etiketi) teknik model adı YOK. Araştırma profilindeki yöntem etiketleri
 * (HiRes-CAM, petri ayar ipucu) araştırmacıya yöntem şeffaflığı için KALIR; CT açıklamasındaki "(YOLOv8s)" çıktı.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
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
import { closeModule, isModuleOpen } from "./aiHubNavigation";

const TEKNIK = /XGBoost|YOLO|GhostNet|Grad-CAM|EfficientNet|ResNet/;

afterEach(async () => {
  mockMode = "veterinarian";
  await act(async () => { await i18n.changeLanguage("tr"); });
});

/** Her modülü sırayla açar, içinde teknik ad arar, `aciklama` bekler, listeye döner. */
function hepsiniDolas(u: ReturnType<typeof render>, moduller: [ad: string, aciklama?: string][]) {
  fireEvent.press(u.getByTestId("gelismis-moduller"));
  for (const [ad, aciklama] of moduller) {
    fireEvent.press(u.getAllByLabelText(ad)[0]);
    expect([ad, isModuleOpen(u, ad)]).toEqual([ad, true]);
    expect([ad, u.queryAllByText(TEKNIK).length, u.queryAllByLabelText(TEKNIK).length]).toEqual([ad, 0, 0]);
    if (aciklama) expect(u.queryByText(aciklama)).not.toBeNull();
    closeModule(u);
  }
}

describe("SHP-14 k — hekime teknik model adı yok", () => {
  it("veteriner: modül listesi + açılan modüllerde (metin + erişilebilirlik) teknik ad YOK; yeni açıklamalar yerinde", () => {
    const u = render(<AiHubScreen />);
    expect(u.queryByText("Yüz ifadesinden ağrı puanı")).not.toBeNull();
    expect(u.queryByText("Belirti, nabız ve ateşten değerlendirme")).not.toBeNull();
    expect(u.queryAllByText(TEKNIK)).toHaveLength(0);
    expect(u.queryAllByLabelText(TEKNIK)).toHaveLength(0);
    hepsiniDolas(u, [
      ["Yüz Ağrısı (FGS)"], ["Termal", "Termal görüntüde sıcaklık farklarını değerlendirir."], ["Segmentasyon", "Kedinin vücut sınırlarını çıkarır."],
      ["Kedi Sesi"], ["Hastalık"], ["Retikülosit"], ["Kedi Organ"],
    ]);
  });

  it("araştırma: CT açıklamasında '(YOLOv8s)' YOK", () => {
    mockMode = "researcher";
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getAllByLabelText("Böbrek CT")[0]);
    expect(u.queryAllByText(/YOLOv8s/)).toHaveLength(0);
    expect(u.queryByText("Böbrek CT görüntüsünde taş, kist ve böbrek dokusu bulur.")).not.toBeNull();
  });

  it("İngilizce veteriner: teknik ad YOK", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    expect(u.queryAllByText(TEKNIK)).toHaveLength(0);
    expect(u.queryAllByLabelText(TEKNIK)).toHaveLength(0);
    hepsiniDolas(u, [["Facial Pain (FGS)"], ["Thermal"], ["Segmentation"], ["Cat Sound"], ["Disease"]]);
  });
});
