// Author: mertaygn, cglrgrkn
/**
 * INC-B-37 (4) Petri kolu (erken inceleme B-G5b-4a2 R2 / PUI-2 / PUI-4). ÖLÇÜLEN: gelişmiş ayar aralık dışıyken [Canlı Kamera] → canlı ilk
 * karede durur, nedeni yazan KALICI kutu ise aynı çizimde kapanıyordu (kutunun girdisinde "canlı mı" vardı) — neden yalnız 3 sn'lik tostta
 * kalıyordu (UX-067 gerilemesi). Tersine, hatalı alan DÜZELTİLİNCE eski ileti ("girilen: 9") kutuda kalıyordu.
 * SÖZLEŞME: canlıya basınca eski kutu kalkar; canlıyı ayar durdurduysa nedeni kutuda KALIR; ayar değişince kutu kalkar.
 */
const mockToast = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 2000,
  aiHataMesaji: jest.fn(() => "hata"),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "researcher", hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 37400;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `B37p-${mockHastaId}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
const mockFoto = jest.fn();
jest.mock("expo-camera", () => {
  const R = require("react");
  return {
    CameraView: R.forwardRef((_p: any, ref: any) => {
      R.useImperativeHandle(ref, () => ({ takePictureAsync: mockFoto }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))],
  };
});
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///tel.jpg", base64: "VEVM", file: null }] })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///tel-kucuk.jpg", base64: "VEVM" })),
}));

import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { isModuleOpen } from "./aiHubNavigation";

jest.setTimeout(20000);

beforeEach(() => {
  mockHastaId += 1;
  mockFoto.mockReset().mockResolvedValue({ uri: "file:///canli.jpg" });
  mockToast.mockClear();
  global.fetch = jest.fn(async () => ({ ok: false, status: 422, json: async () => ({ detail: "Plaka bulunamadı." }) })) as any;
});

const ESIK = "Kuyu skoru eşiği";
const kutu = (u: ReturnType<typeof render>) => u.queryByTestId("analiz-hata-kutusu");
async function petriAc() {
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Petri Kuyu")[0]);
  await waitFor(() => expect(isModuleOpen(u, "Petri Kuyu")).toBe(true));
  fireEvent.press(u.getByLabelText("Gelişmiş araştırma ayarları"));
  return u;
}
const esikYaz = (u: ReturnType<typeof render>, d: string) => act(async () => { fireEvent.changeText(u.getByLabelText(ESIK), d); });
const canliyaBas = (u: ReturnType<typeof render>) => act(async () => { fireEvent.press(u.getByText("Canlı Kamera")); });

it("KRİTİK SIRA: geçersiz ayar canlıyı durdurunca nedeni KALICI kutuda görünür", async () => {
  const u = await petriAc();
  await esikYaz(u, "9");
  await canliyaBas(u);
  await waitFor(() => expect(kutu(u)).not.toBeNull(), { timeout: 5000 });
  expect(mockToast.mock.calls.filter((c) => c[1] === "error")).toEqual([]); // 2.4.5 #20: hata yalnız kutuda
  await waitFor(() => expect(u.queryByText("Canlıyı Durdur")).toBeNull()); // ARA DOĞRULAMA: canlı durdu
  expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining("/vision/em_petri"), expect.anything());
  expect(within(kutu(u)!).getByText(/9/)).toBeTruthy();
});

it("KRİTİK SIRA: ayar düzeltilince eski ileti kutuda KALMAZ", async () => {
  const u = await petriAc();
  await esikYaz(u, "9");
  await canliyaBas(u);
  await waitFor(() => expect(kutu(u)).not.toBeNull(), { timeout: 5000 });
  await esikYaz(u, "0,9");
  expect(kutu(u)).toBeNull();
});

it("KARŞIT: canlıya yeniden basınca (kare gelmeden) önceki kutu kalkar", async () => {
  const u = await petriAc();
  await esikYaz(u, "9");
  await canliyaBas(u);
  await waitFor(() => expect(kutu(u)).not.toBeNull(), { timeout: 5000 });
  mockFoto.mockImplementation(() => new Promise(() => undefined)); // kamera kareyi vermiyor → ayar henüz denetlenmedi
  const simdi = Date.now() + 1000;
  const saat = jest.spyOn(Date, "now").mockReturnValue(simdi);
  await canliyaBas(u);
  expect(u.queryByText("Canlıyı Durdur")).not.toBeNull();
  expect(kutu(u)).toBeNull();
  saat.mockRestore();
  u.unmount();
});
