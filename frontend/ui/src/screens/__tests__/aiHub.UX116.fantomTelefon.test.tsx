// Author: mertaygn, cglrgrkn
/**
 * UX-116 (istem 136B G5-AI): "Fantom sonucunu telefonda okuyamıyorum" — 18 tümör × satır (~9 ekran), "Bu hedefle AI Pro seansı"
 * listenin SONUNDA, analiz düğmesi kamera kartının arkasında 2. ekranda. SONRA: [AI Pro'ya gönder] özetin hemen altında; 5'ten uzun
 * tümör listesi katlı ([Tümörleri göster ▸ (n)]); kabin kamerası kartı katlı ([Kabin kamerası ▸]). Kısa listede davranış AYNEN.
 */
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => true,
}));
jest.mock("@/components/domain/KabinKamerasiKarti", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { KabinKamerasiKarti: (p: { ozet?: unknown }) => React.createElement(View, { testID: "kabin-kamerasi-karti", accessibilityLabel: String(p.ozet) }) };
});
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

const tumor = (id: string) => ({ tumor_id: id, centroid_cabin_mm: null, area_mm2: null, area_px: 900 });
const FANTOM = (n: number) => ({
  status: "success", success: true, method: "coil_ring", mm_per_px: 0.31, n_tumor: n,
  tumor_regions: Array.from({ length: n }, (_, i) => tumor(`T${i + 1}`)), image_base64: "OUT64", reliable: true,
  pemf_kapisi: { surulebilir: false, pemf_gecerli: false, nedenler: [], eylem: "", mesajlar: [], varsayimlar: [] },
});

let mockYanit: any = null;
beforeEach(() => {
  mockHastaId += 1;
  mockMode = "researcher";
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => mockYanit })) as any;
});

async function fantom(n: number) {
  mockYanit = FANTOM(n);
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Fantom Tümör")[0]);
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
  await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
  await waitFor(() => expect(u.queryByTestId("pemf-kapisi")).not.toBeNull());
  return u;
}
const KOPRU = /AI Pro seansı/;
/** Aç / kapat düğmesine bas. `Button` aynı düğmenin 400 ms içindeki ikinci basışını yutar → saat ileri alınır. */
let kayma = 0;
const gercekSimdi = Date.now.bind(Date);
function acKapat(u: ReturnType<typeof render>, testID: string) {
  kayma += 1000;
  const saat = jest.spyOn(Date, "now").mockImplementation(() => gercekSimdi() + kayma);
  fireEvent.press(u.getByTestId(testID));
  saat.mockRestore();
}

describe("UX-116 · fantom sonucu telefonda okunur", () => {
  const katKapali = (u: ReturnType<typeof render>, n: number) => {
    expect(u.queryByTestId("fantom-tumorler") === null).toBe(true);
    expect(u.getByText(`Tümörleri göster (${n})`)).toBeTruthy(); // kaç satır olduğu düğmede
    expect(u.getByTestId("fantom-tumorler-ac").props.accessibilityState).toMatchObject({ expanded: false });
  };

  it("8 tümör → liste KATLI ('Tümörleri göster (8)'), köprü özetin altında ve listeden ÖNCE; açınca 8 satır", async () => {
    const u = await fantom(8);
    katKapali(u, 8);
    const json = JSON.stringify(u.toJSON());
    expect(json.indexOf("AI Pro seansı")).toBeGreaterThan(-1);
    expect(json.indexOf("AI Pro seansı")).toBeLessThan(json.indexOf("Tümörleri göster"));
    expect(json.indexOf('"pemf-kapisi"')).toBeLessThan(json.indexOf("AI Pro seansı")); // K-b22 #14: önce geçerlilik hükmü, sonra eylem
    expect(u.queryAllByLabelText(KOPRU)).toHaveLength(1);
    acKapat(u, "fantom-tumorler-ac");
    expect(rowLabels(u, "fantom-tumorler")).toHaveLength(8);
    expect(u.queryAllByText(/^Tümör T\d$/)).toHaveLength(8);
    expect(u.getByTestId("fantom-tumorler-ac").props.accessibilityState).toMatchObject({ expanded: true });
    acKapat(u, "fantom-tumorler-ac");
    katKapali(u, 8);
  });

  it("5 tümör (eşik) → katlama YOK, satırlar görünür", async () => {
    const u = await fantom(5);
    expect(u.queryByTestId("fantom-tumorler-ac")).toBeNull();
    expect(u.queryAllByText(/^Tümör T\d/)).toHaveLength(5);
  });

  it("6 tümör → katlı (eşiğin bir üstü)", async () => {
    const u = await fantom(6);
    katKapali(u, 6);
  });

  it("kabin kamerası kartı katlı başlar (yalnız SORUN varken çizilir — K-b22 #13); [Kabin kamerası] tam kartı açar / katlar", () => {
    const kip = () => u.getByTestId("kabin-kamerasi-karti").props.accessibilityLabel;
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Fantom Tümör")[0]);
    expect(kip()).toBe("katli");
    const dugme = () => u.getByTestId("fantom-kamera-ac");
    expect(u.getByText("Kabin kamerası")).toBeTruthy();
    expect(dugme().props.accessibilityState).toMatchObject({ expanded: false });
    acKapat(u, "fantom-kamera-ac");
    expect(kip()).toBe("false");
    expect(dugme().props.accessibilityState).toMatchObject({ expanded: true });
    acKapat(u, "fantom-kamera-ac");
    expect(kip()).toBe("katli");
  });

  it("tespit yoksa köprü YOK", async () => {
    mockYanit = { status: "no_detection", success: true, n_tumor: 0, tumor_regions: [], image_base64: "X" };
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Fantom Tümör")[0]);
    await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
    await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
    await waitFor(() => expect(u.queryAllByText(/tümör/i).length).toBeGreaterThan(0));
    expect(u.queryAllByLabelText(KOPRU)).toHaveLength(0);
  });
});
