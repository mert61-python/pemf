// Author: mertaygn, cglrgrkn
/**
 * UX-022 (istem 136B G5-AI): termal ısı haritası termal görüntünün kendi kırmızı-sarısıyla karışıyordu, ölçeği yoktu, başlığı
 * büyük harfle ~26 sözcüktü. Sunucu artık termal haritayı TEK RENK KONTUR çizer ve `xai_gosterim: "kontur"` döner
 * (backend/ai/tests/test_UX022_*.py). Arayüz: konturlu haritada başlık KISA ("Modelin dikkat ettiği bölge" + açıklanan karar) ve altında
 * "ince ↔ kalın" ölçeği. KARŞIT: `xai_gosterim` yoksa (eski sunucu, jet harita) eski başlık kalır, ölçek YAZILMAZ.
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
import { Image } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";

function fetchYaniti(govde: any) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, json: async () => govde });
}

async function termalAnalizi(govde: any) {
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Termal")[0]);
  const adaylar = u.getAllByText("Galeriden Seç");
  await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
  fireEvent.press(u.getByText(/Isı haritası üret \(modelin baktığı bölgeler/));
  fetchYaniti(govde);
  await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
  return u;
}

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const KONTUR = { status: "success", image_base64: "IMG64", xai_image_base64: "XAI64", xai_method: "hirescam", xai_gosterim: "kontur" };
const olcek = (u: any) => u.queryByTestId("xai-olcek");

describe("UX-022: konturlu termal harita — kısa başlık + ince ↔ kalın ölçeği", () => {
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("Hasta + kontur → 'Modelin dikkat ettiği bölge — “riskli” kararı' + ölçek; eski uzun başlık YOK", async () => {
    const u = await termalAnalizi({ ...KONTUR, xai_hedef: "Sick", prediction: { label: "Sick", confidence: 0.97, probability_sick: 0.97 } });
    await waitFor(() => expect(u.queryByText("Modelin dikkat ettiği bölge — “riskli” kararı")).not.toBeNull());
    expect(u.queryByText(/^Isı haritası — /)).toBeNull(); // eski uzun başlık (üret düğmesi "Isı haritası üret" kalır)
    expect(olcek(u)).not.toBeNull();
    expect(olcek(u).props.children).toBe("Camgöbeği çizgi: ince = az etkili ↔ kalın = çok etkili. Öteki renkler görüntünün kendi sıcaklık renkleridir.");
  });

  it("Sağlıklı + kontur → '… “sağlıklı” kararı' + ölçek", async () => {
    const u = await termalAnalizi({ ...KONTUR, xai_hedef: "Healthy", prediction: { label: "Healthy", confidence: 0.99, probability_sick: 0.01 } });
    await waitFor(() => expect(u.queryByText("Modelin dikkat ettiği bölge — “sağlıklı” kararı")).not.toBeNull());
    expect(olcek(u)).not.toBeNull();
  });

  it("kontur + karar iddiası yok (sınıf ayırmayan yöntem) → yalnız 'Modelin dikkat ettiği bölge'", async () => {
    const u = await termalAnalizi({ ...KONTUR, prediction: { label: "Healthy", confidence: 0.99, probability_sick: 0.01 } });
    await waitFor(() => expect(u.queryByText("Modelin dikkat ettiği bölge")).not.toBeNull());
    expect(u.queryByText(/kararı$/)).toBeNull();
    expect(olcek(u)).not.toBeNull();
  });

  it("KARŞIT: xai_gosterim YOK (eski sunucu, jet harita) → eski başlık, ölçek YAZILMAZ", async () => {
    const u = await termalAnalizi({ status: "success", image_base64: "IMG64", xai_image_base64: "XAI64", xai_hedef: "Sick",
      prediction: { label: "Sick", confidence: 0.97, probability_sick: 0.97 } });
    await waitFor(() => expect(u.queryByText(/^Isı haritası — modeli “Riskli” kararına/)).not.toBeNull());
    expect(olcek(u)).toBeNull();
    expect(u.queryByText(/Modelin dikkat ettiği bölge/)).toBeNull();
  });

  it("İngilizce: kısa başlık + ölçek", async () => {
    await act(async () => { await i18n.changeLanguage("en"); });
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Thermal")[0]);
    const adaylar = u.getAllByText("Choose from Gallery");
    await act(async () => { fireEvent.press(adaylar[adaylar.length - 1]); });
    fireEvent.press(u.getByText(/Generate heat map \(the regions the model looked at/));
    fetchYaniti({ ...KONTUR, xai_hedef: "Sick", prediction: { label: "Sick", confidence: 0.97, probability_sick: 0.97 } });
    await act(async () => { fireEvent.press(u.getByText("Evaluate")); });
    await waitFor(() => expect(u.queryByText("Where the model focused — “at risk” decision")).not.toBeNull());
    expect(olcek(u).props.children).toBe("Cyan line: thin = little influence ↔ thick = strong influence. The other colors are the image's own temperature colors.");
  });
});
