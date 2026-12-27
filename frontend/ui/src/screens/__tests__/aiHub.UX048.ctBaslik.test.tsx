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

describe("UX-048 · CT başlığı düşük güvende 'olası'", () => {
  it("taş %41 → '⚠ Olası 1 böbrek taşı (güven düşük, en çok %41) — uzman değerlendirsin'; kesin 'bulgusu' YOK", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney", 0.9), det("Kidney Stone", 0.41)]), /Olası|bulgusu/);
    expect(u.queryAllByText("⚠ Olası 1 böbrek taşı (güven düşük, en çok %41) — uzman değerlendirsin")).toHaveLength(1);
    expect(u.queryAllByText(/böbrek taşı bulgusu/)).toHaveLength(0);
  });

  it("taş %41 + kist %49 → en yüksek %49 ile 'olası'; sınır: %50 → kesin başlık AYNEN", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.41), det("Kidney Cyst", 0.49)]), /Olası|bulgusu/);
    expect(u.queryAllByText("⚠ Olası 1 böbrek taşı + 1 kist (güven düşük, en çok %49) — uzman değerlendirsin")).toHaveLength(1);
    u.unmount();
    mockHastaId += 1;
    const v = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.5)]), /Olası|bulgusu/);
    expect(v.queryAllByText("⚠ 1 böbrek taşı bulgusu")).toHaveLength(1);
  });

  it("KRİTİK (K-b22 #6): eşik ekranda yazılan yuvarlanmış yüzdeyle — %49,4 'olası … en çok %49', %49,6 (ekranda %50) kesin başlık", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.494)]), /Olası|bulgusu/);
    expect(u.queryAllByText(/en çok %49\)/)).toHaveLength(1);
    u.unmount();
    mockHastaId += 1;
    const v = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.496)]), /Olası|bulgusu/);
    expect(v.queryAllByText("⚠ 1 böbrek taşı bulgusu")).toHaveLength(1);
    expect(v.queryAllByText(/en çok %50/)).toHaveLength(0);
  });

  it.each([[0.4, "warning"], [0.8, "danger"]] as const)("KRİTİK (K-b22 #5): taş güveni %s → kutunun zemini ve kenarlığı da '%s' renginde", async (guven, renk) => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", guven)]), /Olası|bulgusu/);
    expect(StyleSheet.flatten(u.getByTestId("ct-bulgu").props.style)).toMatchObject({ backgroundColor: colors[renk] + "22", borderColor: colors[renk] });
  });

  it("yalnız kist %30 → 'Olası 1 kist …' uyarı renginde; kesin taş (%80) tehlike renginde", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Cyst", 0.3)]), /Olası|bulgusu/);
    const olasi = u.queryAllByText("⚠ Olası 1 kist (güven düşük, en çok %30) — uzman değerlendirsin")[0];
    expect(StyleSheet.flatten(olasi?.props.style).color).toBe(colors.warning);
    u.unmount();
    mockHastaId += 1;
    const v = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.8)]), /Olası|bulgusu/);
    expect(StyleSheet.flatten(v.queryAllByText("⚠ 1 böbrek taşı bulgusu")[0]?.props.style).color).toBe(colors.danger);
    v.unmount();
    mockHastaId += 1;
    const w = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.4)]), /Olası|bulgusu/);
    expect(StyleSheet.flatten(w.queryAllByText(/^⚠ Olası 1 böbrek taşı/)[0]?.props.style).color).toBe(colors.warning);
  });

  it("taşlardan biri yüksek güvenli (%30 + %80) → kesin başlık AYNEN ('olası' YOK)", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone", 0.3), det("Kidney Stone", 0.8)]), /Olası|bulgusu/);
    expect(u.queryAllByText("⚠ 2 böbrek taşı bulgusu")).toHaveLength(1);
    expect(u.queryAllByText(/Olası/)).toHaveLength(0);
  });

  it("güven bilinmiyorsa (conf yok) düşük denmez → kesin başlık AYNEN", async () => {
    const u = await analiz("Böbrek CT", "Değerlendir", CT([det("Kidney Stone")]), /Olası|bulgusu/);
    expect(u.queryAllByText("⚠ 1 böbrek taşı bulgusu")).toHaveLength(1);
    expect(u.queryAllByText(/Olası/)).toHaveLength(0);
  });
});
