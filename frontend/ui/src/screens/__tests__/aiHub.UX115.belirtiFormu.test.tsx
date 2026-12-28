// Author: mertaygn, cglrgrkn
/**
 * UX-115 (istem 136B G5-AI; DiseaseModule kolu — PatientScreen kolu C:G5-H): belirti formunda etiket yalnız yer tutucuydu — yazmaya
 * başlayınca kutunun ne olduğu kayboluyordu; klavyedeki "İleri" sonraki kutuya geçmiyordu. SONRA: her kutunun üstünde KALICI etiket;
 * returnKeyType "next" (son kutuda "done") ve İleri sonraki kutuya odaklanır.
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
import { TextInput } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";

function hastalikAc() {
  const u = render(<AiHubScreen />);
  fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
  return u;
}

describe("UX-115 — belirti formu: kalıcı etiket + İleri", () => {
  const ETIKETLER = ["Yaş", "Kilo (kg)", "Nabız (atım/dk)", "Ateş (°C)", "Süre (gün)"];

  it("her kutunun üstünde görünür etiket (yer tutucuya ek)", () => {
    const u = hastalikAc();
    for (const e of ETIKETLER) expect(u.queryAllByText(e)).toHaveLength(1);
  });

  it("İleri → sonraki kutu; son kutu 'done' ve klavyeyi kapatır", () => {
    const u = hastalikAc();
    const girdiler = u.UNSAFE_getAllByType(TextInput).filter((g: any) => ETIKETLER.includes(g.props.accessibilityLabel));
    expect(girdiler.map((g: any) => g.props.accessibilityLabel)).toEqual(ETIKETLER);
    expect(girdiler.map((g: any) => g.props.returnKeyType)).toEqual(["next", "next", "next", "next", "done"]);
    expect(girdiler.map((g: any) => g.props.blurOnSubmit)).toEqual([false, false, false, false, true]);
    for (let i = 0; i < 4; i++) {
      const hedef = girdiler[i + 1].instance;
      const odak = jest.spyOn(hedef, "focus");
      odak.mockClear();
      act(() => { girdiler[i].props.onSubmitEditing(); });
      expect(odak).toHaveBeenCalled();
      expect(odak.mock.contexts.every((c: unknown) => c === hedef)).toBe(true); // yalnız SONRAKİ kutu
      odak.mockRestore();
    }
    expect(() => act(() => { girdiler[4].props.onSubmitEditing(); })).not.toThrow();
  });
});
