// Author: mertaygn, cglrgrkn
/**
 * UX-118 (istem 136B G5-AI): analiz beklemesinde (≈27 sn) tek ipucu düğmedeki kesik "Analiz Ediliyor…" idi. SONRA: düğme
 * "Değerlendiriliyor…"; altında "Genelde 5–30 sn sürer · N sn geçti" ve geçen süreyle dolan çubuk (30 sn'de %95'te durur —
 * bitmiş gibi görünmez); yanıt gelince çubuk kaybolur. Ortak bileşen (AnalizBekleme) her analiz düğmesinin altında.
 */
let mockMode = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: jest.fn(() => "hata"),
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
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 900;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `Kedi-${mockHastaId}` } }),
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
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  MediaTypeOptions: { Images: "Images" },
}));
jest.mock("expo-image-manipulator", () => ({
  manipulateAsync: jest.fn(async () => ({ uri: "file:///kucuk.jpg", base64: "KUCUK64" })),
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

import React from "react";
import { Image, StyleSheet } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { actionButton } from "./aiHubNavigation";

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const bekleme = (u: any) => u.queryByTestId("analiz-bekleme");
const dolgu = (u: any) => StyleSheet.flatten(u.queryByTestId("analiz-bekleme-dolgu")?.props.style)?.width;

describe("UX-118 · analiz beklemesi: süre beklentisi + ilerleme çubuğu", () => {
  it("bekleme sırasında düğme 'Değerlendiriliyor…', ipucu ve çubuk geçen süreyle ilerler; yanıt gelince kaybolur", async () => {
    jest.useFakeTimers();
    let coz: (v: any) => void = () => {};
    (global.fetch as jest.Mock).mockImplementation(() => new Promise((r) => { coz = r; }));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Termal")[0]);
    const adaylar = u.getAllByText("Galeriden Seç");
    await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
    expect(bekleme(u)).toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    expect(actionButton(u, "Değerlendiriliyor…").props.accessibilityState).toMatchObject({ disabled: true });
    expect(bekleme(u) === null).toBe(false);
    expect(u.queryAllByText("Değerlendiriliyor…")).toHaveLength(2); // düğme + bekleme kutusunun başlığı
    expect(u.queryByText("Genelde 5–30 sn sürer · 0 sn geçti")).not.toBeNull();
    expect(dolgu(u)).toBe("0%");
    await act(async () => { jest.advanceTimersByTime(15000); });
    expect(u.queryByText("Genelde 5–30 sn sürer · 15 sn geçti")).not.toBeNull();
    expect(dolgu(u)).toBe("50%");
    await act(async () => { jest.advanceTimersByTime(45000); });
    expect(dolgu(u)).toBe("95%"); // 60 sn: %95'te durur
    await act(async () => { coz({ ok: true, json: async () => ({ status: "success", image_base64: "X", prediction: { label: "Healthy", confidence: 0.9 } }) }); });
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
    expect(bekleme(u)).toBeNull();
    expect(u.queryAllByText("Değerlendiriliyor…")).toHaveLength(0);
    jest.useRealTimers();
  });

  it.each([[true, "Birkaç dakika sürebilir · 150 sn geçti", "50%"], [false, "Genelde 5–30 sn sürer · 150 sn geçti", "95%"]])(
    "KRİTİK (K-b22 #4): patolojide ısı haritası %s → '%s', çubuk %s", async (harita, ipucu, oran) => {
      jest.useFakeTimers();
      mockMode = "researcher";
      (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => {}));
      const u = render(<Ekran />);
      fireEvent.press(u.getAllByLabelText("Böbrek Patoloji")[0]);
      if (harita) fireEvent.press(u.getByText(/Isı haritası üret/));
      await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
      await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
      await act(async () => { jest.advanceTimersByTime(150_000); });
      expect(u.queryByText(ipucu)).not.toBeNull();
      expect(dolgu(u)).toBe(oran);
      jest.useRealTimers();
    });

  it("İngilizce ipucu", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => {}));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Thermal")[0]);
    const adaylar = u.getAllByText("Choose from Gallery");
    await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
    await act(async () => { fireEvent.press(u.getByText("Evaluate")); });
    expect(u.queryByText("Usually takes 5–30 s · 0 s elapsed")).not.toBeNull();
    expect(actionButton(u, "Evaluating…")).toBeTruthy();
    expect(u.queryAllByText("Evaluating…")).toHaveLength(2);
    await act(async () => { await i18n.changeLanguage("tr"); });
  });
});
