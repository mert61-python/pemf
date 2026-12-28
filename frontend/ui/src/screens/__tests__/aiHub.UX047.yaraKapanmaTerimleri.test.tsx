// Author: mertaygn, cglrgrkn
/**
 * UX-047 (istem 136B G5-AI): yara kapanma sonucu jargonla doluydu ("ORT. GAP · MAKS GAP · coverage 0.1368 · skor 0.8285 · cihaz: cpu
 * · ROI · Overlay") ve araştırma sonucunun altında "veteriner hekim muayenesinin yerine geçmez" yazıyordu. SONRA: "boşluk",
 * "kaplama", "ilgi bölgesi", "Bindirme"; "cihaz: cpu" gizli; araştırma profilinde sorumluluk notu "Araştırma amaçlıdır, klinik
 * karar için kullanılmaz". KARŞIT: veteriner profilinde hekim notu AYNEN.
 */
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///g.jpg", base64: "G64", file: null }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///g-kucuk.jpg", base64: "G64" })),
}));
let mockMode = "researcher";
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
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
// Her test FARKLI hasta id'si alır → ekranın KENDİ resetAiCachesForOwner mekanizması
// modül-seviyesi cache'leri temizler (moduleCache testler arası sızıyordu — ölçüldü;
// resetModules çözümü React kopyasını da tazeleyip render'ı kırıyor, KULLANMA).
let mockHastaId = 1;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `Deney-${mockHastaId}` } }),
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
// Dosya seçici: TIF dosyası (native foto seçici TIFF listelemez → DocumentPicker deseni)
let mockDosyaAdi = "CONTROL-0H.tif";
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: `file:///${mockDosyaAdi}`, name: mockDosyaAdi, file: null }],
  })),
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { rowLabels } from "./aiHubNavigation";

const TAM_YANIT = {
  status: "success", n_cells: 2085, coverage_ratio: 0.47, score_mean: 0.61,
  scratch_yonu: "dikey", pixel_mm: 0.0016, device: "cuda:0",
  closure: { closure_pct: 29.3, mean_gap_um: 428, max_gap_um: 1278.4, gap_area_mm2: 1.0422 },
  input_image_base64: "GIRDI64", seg_image_base64: "SEG64",
  overlay_image_base64: "OV64", analysis_image_base64: "AN64", closure_image_base64: "CL64",
};

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

async function moduluAcVeSec(u: ReturnType<typeof render>) {
  fireEvent.press(u.getAllByLabelText("Yara Kapanma (Scratch)")[0]);
  fireEvent.press(u.getByText(/Görüntü seç/));
  await waitFor(() => u.getByText(mockDosyaAdi));
}

beforeEach(() => {
  mockDosyaAdi = "CONTROL-0H.tif";
  mockHastaId += 1;              // sahip değişimi → ekran cache'leri kendisi temizler
  mockMode = "researcher";
  global.fetch = jest.fn();
});


describe("UX-047 · yara kapanma terimleri + araştırma notu", () => {
  it("metrik etiketleri Türkçe; 'cihaz' satırda YOK; galeri 'Bindirme' + notlarda 'ilgi bölgesi'; araştırma notu", async () => {
    const u = render(<Ekran />);
    await moduluAcVeSec(u);
    fetchYaniti(TAM_YANIT);
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => u.getByText("Kapanma %29,3"));
    expect(rowLabels(u, "scratch-olculer")).toEqual([
      "Hücre sayısı · 2085", "Boşluk alanı · 1,0422 mm²", "Kaplama oranı · 0,47", "Ort. boşluk · 428 µm", "En geniş boşluk · 1278,4 µm", "Skor · 0,61",
    ]);
    expect(u.queryAllByText(/cihaz:|cuda|coverage|Gap|gap\b/)).toHaveLength(0);
    expect(u.queryByText("Bindirme")).not.toBeNull();
    expect(u.queryAllByText(/ROI|Overlay/)).toHaveLength(0);
    expect(u.queryByText("Görsel içi sayımlar ilgi bölgesi bandına aittir; toplam hücre sayısı sonuç panelindedir.")).not.toBeNull();
    expect(u.queryByText("Araştırma amaçlıdır; klinik karar için kullanılmaz.")).not.toBeNull();
    expect(u.queryAllByText(/veteriner hekim muayenesi/)).toHaveLength(0);
  });

  it("KARŞIT: veteriner profilinde (Termal) hekim sorumluluk notu AYNEN", async () => {
    mockMode = "veterinarian";
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Termal")[0]);
    const adaylar = u.getAllByText("Galeriden Seç");
    await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
    fetchYaniti({ status: "success", image_base64: "X", prediction: { label: "Healthy", confidence: 0.9 } });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(u.queryAllByText(/veteriner hekim muayenesi ve teşhisinin yerine geçmez/).length).toBe(1));
    expect(u.queryAllByText(/Araştırma amaçlıdır/)).toHaveLength(0);
  });
});
