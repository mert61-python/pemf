// Author: mertaygn, cglrgrkn
/**
 * UX-048 (istem 136B G5-AI): böbrek CT başlığı "⚠ 1 böbrek taşı bulgusu" — taşın güveni %41 iken kesin bulgu gibi. SONRA: taş / kist
 * tespitlerinin EN YÜKSEK güveni %50'nin altındaysa "⚠ Olası 1 böbrek taşı (güven düşük, en çok %41) — uzman değerlendirsin" (uyarı
 * rengi); güven ≥ %50 ya da güven bilinmiyorsa başlık AYNEN.
 */
let mockMode = "researcher";
const mockToast = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: jest.fn(() => "hata"),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 900;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `V2V3-${mockHastaId}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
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
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///g.jpg", base64: "G64", file: null }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///g-kucuk.jpg", base64: "G64" })),
}));

import React from "react";
import { StyleSheet } from "react-native";
import { colors } from "@/theme/tokens";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { rowLabels } from "./aiHubNavigation";

const det = (cls: string, conf?: number) => ({ class_name: cls, bbox_xyxy: [10, 10, 50, 50], ...(conf === undefined ? {} : { conf }) });
const CT = (dets: any[]) => {
  const cc: Record<string, number> = {};
  for (const d of dets) cc[d.class_name] = (cc[d.class_name] || 0) + 1;
  return { status: "success", image_base64: "OUT64", class_counts: cc, detections: dets };
};

let mockYanit: any = null;
beforeEach(() => {
  mockHastaId += 1;
  mockMode = "researcher";
  mockToast.mockClear();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => mockYanit })) as any;
});

async function analiz(etiket: string, dugme: string, yanit: any, bekle: RegExp) {
  mockYanit = yanit;
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText(etiket)[0]);
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
  await act(async () => { fireEvent.press(u.getByText(dugme)); });
  await waitFor(() => expect(u.queryAllByText(bekle).length).toBeGreaterThan(0));
  return u;
}

const baslik = (u: ReturnType<typeof render>) => u.getByTestId("ct-bulgu").props.children;
const UZMAN = "Güven düşük — uzman değerlendirsin.";
const ct = (dets: any[]) => analiz("Böbrek CT", "Değerlendir", CT(dets), /Olası|bulgusu/);

describe("UX-048 · CT başlığı düşük güvende 'olası'", () => {
  it("taş %41 → 'Olası böbrek taşı' + 'Güven düşük — uzman değerlendirsin.' + satırda yüzdesi; kesin 'bulgusu' YOK", async () => {
    const u = await ct([det("Kidney", 0.9), det("Kidney Stone", 0.41)]);
    expect(baslik(u)).toBe("Olası böbrek taşı");
    expect(u.queryAllByText(UZMAN)).toHaveLength(1);
    expect(rowLabels(u, "ct-tespitler")).toEqual(["Böbrek dokusu · %90", "Böbrek taşı · %41 · düşük", "Böbrek kisti · yok"]);
    expect(u.queryAllByText(/bulgusu/)).toHaveLength(0);
  });

  it("taş %41 + kist %49 → ikisi de 'olası'; sınır: %50 → kesin başlık", async () => {
    const u = await ct([det("Kidney Stone", 0.41), det("Kidney Cyst", 0.49)]);
    expect(baslik(u)).toBe("Olası böbrek taşı + böbrek kisti");
    expect(rowLabels(u, "ct-tespitler")).toEqual(["Böbrek taşı · %41 · düşük", "Böbrek kisti · %49 · düşük"]);
    u.unmount();
    mockHastaId += 1;
    const v = await ct([det("Kidney Stone", 0.5)]);
    expect(baslik(v)).toBe("Böbrek taşı bulgusu");
    expect(v.queryAllByText(UZMAN)).toHaveLength(0);
  });

  it("KRİTİK (K-b22 #6): eşik ekranda yazılan yuvarlanmış yüzdeyle — %49,4 'olası' (%49 · düşük), %49,6 (ekranda %50) kesin başlık", async () => {
    const u = await ct([det("Kidney Stone", 0.494)]);
    expect([baslik(u), ...rowLabels(u, "ct-tespitler")]).toEqual(["Olası böbrek taşı", "Böbrek taşı · %49 · düşük"]);
    u.unmount();
    mockHastaId += 1;
    const v = await ct([det("Kidney Stone", 0.496)]);
    expect([baslik(v), ...rowLabels(v, "ct-tespitler")]).toEqual(["Böbrek taşı bulgusu", "Böbrek taşı · %50"]);
  });

  it.each([["Kidney Stone", 0.4, true], ["Kidney Stone", 0.8, false], ["Kidney Cyst", 0.3, true], ["Kidney Cyst", 0.8, false]] as const)(
    "KRİTİK (K-b22 #5): %s %s → düşük güven YAZIYLA söylenir (%s), renk hiçbirinde anlam taşımaz", async (sinif, guven, dusuk) => {
      const u = await ct([det(sinif, guven)]);
      const ad = sinif === "Kidney Stone" ? "öbrek taşı" : "öbrek kisti";
      expect(baslik(u)).toBe(dusuk ? `Olası b${ad}` : `B${ad} bulgusu`);
      expect(u.queryAllByText(UZMAN)).toHaveLength(dusuk ? 1 : 0);
      expect(StyleSheet.flatten(u.getByTestId("ct-bulgu").props.style).color).toBe(colors.text);
    });

  it("taşlardan biri yüksek güvenli (%30 + %80) → kesin başlık ('olası' YOK); düşük olan satırında söylenir", async () => {
    const u = await ct([det("Kidney Stone", 0.3), det("Kidney Stone", 0.8)]);
    expect(baslik(u)).toBe("2 böbrek taşı bulgusu");
    expect(u.queryAllByText(/Olası/)).toHaveLength(0);
    expect(rowLabels(u, "ct-tespitler")).toEqual(["Böbrek taşı (soldan 1.) · %30 · düşük", "Böbrek taşı (soldan 2.) · %80"]);
  });

  it("güven bilinmiyorsa (conf yok) düşük denmez → kesin başlık", async () => {
    const u = await ct([det("Kidney Stone")]);
    expect(baslik(u)).toBe("Böbrek taşı bulgusu");
    expect(u.queryAllByText(/Olası|düşük/)).toHaveLength(0);
  });

  it("KRİTİK: böbrek dokusu görülmeden taş bulunduysa 'değerlendirilemedi' DENMEZ (bulguyla çelişirdi); hiçbir şey bulunmadıysa denir", async () => {
    const u = await ct([det("Kidney Stone", 0.8)]);
    expect(u.queryAllByText(/değerlendirilemedi/)).toHaveLength(0);
    u.unmount();
    mockHastaId += 1;
    const v = await analiz("Böbrek CT", "Değerlendir", CT([]), /bulunamadı/);
    expect(baslik(v)).toBe("Böbrek dokusu bulunamadı");
    expect(v.queryAllByText(/taş ve kist değerlendirilemedi/)).toHaveLength(1);
  });
});
