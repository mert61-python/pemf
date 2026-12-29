// Author: mertaygn, cglrgrkn
/**
 * UX-027 (istem 136B G5-AI; LİSTE-243-TAMAM karar 11): Segmentasyon modülü hekime "1 kedi tespit edildi · ön-işleme adımıdır"
 * dışında bir şey söylemiyordu. Karar: modül SİLİNMEZ — "Gelişmiş" altında KATLI durur; organ analizinin içinde iç adım olarak
 * zaten çalışır. Bu test DAVRANIŞI kilitler: açılışta segmentasyon kartı görünmez, "Gelişmiş" düğmesi kapalıdır; dokununca kart
 * görünür ve modül açılabilir; yeniden dokununca kart (ve açık gövdesi) gizlenir. Araştırma profilinde gelişmiş modül yok → düğme yok.
 */
let mockMode: "veterinarian" | "researcher" = "veterinarian";
let mockResearch = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/system/info" ? { moduleLockEnforced: true } : null)), // DS-11: kilidi uygulayan sunucu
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
  useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionFresh: false }),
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
import { Dimensions, StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { closeModule, isModuleOpen } from "./aiHubNavigation";

const GELISMIS = "gelismis-moduller";
const acikMi = (d: any): boolean => d.props.accessibilityState?.expanded === true;

afterEach(async () => {
  mockMode = "veterinarian";
  mockResearch = true;
  await act(async () => { await i18n.changeLanguage("tr"); });
});

describe("UX-027 — Segmentasyon 'Gelişmiş' altında katlı", () => {
  it("açılışta segmentasyon kartı YOK, 'Gelişmiş' kapalı; öteki modüller yerinde", () => {
    const u = render(<AiHubScreen />);
    expect(u.queryAllByLabelText("Segmentasyon")).toHaveLength(0);
    const g = u.getByTestId(GELISMIS);
    expect(acikMi(g)).toBe(false);
    expect(u.queryByText("Gelişmiş")).not.toBeNull();
    expect(u.getAllByLabelText("Yüz Ağrısı (FGS)").length).toBeGreaterThan(0);
    expect(u.getAllByLabelText("Kedi Organ").length).toBeGreaterThan(0);
  });

  it("'Gelişmiş'e dokununca kart görünür, modül açılır; listeye dönünce kat AÇIK kalır; yeniden dokununca kart ve açıklaması gizlenir", () => {
    const u = render(<AiHubScreen />);
    fireEvent.press(u.getByTestId(GELISMIS));
    expect(acikMi(u.getByTestId(GELISMIS))).toBe(true);
    expect(u.getByText(/organ analizinin içinde zaten kendiliğinden çalışır/)).toBeTruthy();
    const kart = u.getAllByLabelText("Segmentasyon")[0];
    expect(isModuleOpen(u, "Segmentasyon")).toBe(false);
    fireEvent.press(kart);
    expect(isModuleOpen(u, "Segmentasyon")).toBe(true);
    expect(u.getByText("Kedinin vücut sınırlarını çıkarır.")).toBeTruthy();
    closeModule(u);
    expect(isModuleOpen(u, "Segmentasyon")).toBe(false);
    expect(acikMi(u.getByTestId(GELISMIS))).toBe(true);
    expect(u.queryAllByLabelText("Segmentasyon")).toHaveLength(1);
    fireEvent.press(u.getByTestId(GELISMIS));
    expect(u.queryAllByLabelText("Segmentasyon")).toHaveLength(0);
    expect(u.queryByText(/organ analizinin içinde/)).toBeNull();
  });

  it.each([[360, "column", "nowrap"], [1440, "row", "wrap"]])("%i px: telefonda kart ekranın eninde kalır (sarma açıkken uzun sözcük onu genişletiyordu)", (width, flexDirection, flexWrap) => {
    const old = Dimensions.get("window");
    act(() => Dimensions.set({ window: { ...old, width, height: 900 } }));
    try {
      const u = render(<AiHubScreen />);
      fireEvent.press(u.getByTestId(GELISMIS));
      let n = u.getByText(/organ analizinin içinde zaten kendiliğinden çalışır/).parent;
      while (n && !StyleSheet.flatten(n.props.style)?.flexDirection) n = n.parent;
      expect(StyleSheet.flatten(n!.props.style)).toMatchObject({ flexDirection, flexWrap });
      u.unmount();
    } finally {
      act(() => Dimensions.set({ window: old }));
    }
  });

  it("araştırma profilinde gelişmiş modül yok → düğme de yok", () => {
    mockMode = "researcher";
    const u = render(<AiHubScreen />);
    expect(u.queryByTestId(GELISMIS)).toBeNull();
    expect(u.getAllByLabelText("Fantom Tümör").length).toBeGreaterThan(0);
  });

  it("modül kartı ayrı işleve taşındı: eklenti kapısı rozeti AYNEN (etiket + dokununca plan penceresi)", async () => {
    mockMode = "researcher";
    mockResearch = false;
    const u = render(<AiHubScreen />);
    expect(await u.findByLabelText("Fantom Tümör — araştırma eklentisi gerekli")).toBeTruthy();
    expect(u.queryByText(/^Kanser-araştırma modelleri/)).toBeNull(); // plan penceresi (UX-049 açıklaması da "eklentisiyle açılır" der)
    fireEvent.press(u.getAllByLabelText("Araştırma eklentisi gerekli")[0]);
    expect(u.getByText(/^Kanser-araştırma modelleri/)).toBeTruthy();
  });

  it("İngilizce: 'Advanced' + açıklama", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<AiHubScreen />);
    expect(u.queryByText("Advanced")).not.toBeNull();
    fireEvent.press(u.getByTestId(GELISMIS));
    expect(u.getByText(/already runs automatically inside the organ analysis/)).toBeTruthy();
    expect(u.getAllByLabelText("Segmentation").length).toBeGreaterThan(0);
  });
});
