// Author: mertaygn, cglrgrkn
/**
 * INC-B-33 / K-b22 #1 (erken inceleme B-G5AI-2, istem 136B G5b-4a2). ÖLÇÜLEN (r243/b ab64dbc6): UX-067'nin kalıcı hata kutusu yalnız yeni
 * analiz başlayınca ya da [Kapat]la kalkıyordu — termalde reddedilen görüntünün yerine yenisi seçilince "…termal görüntü değil…" yeni
 * görüntünün altında kalıyor (yeni girdi de hatalıymış gibi), Hastalık'ta "en az 2 belirti seçin" belirti seçildikten sonra da duruyordu.
 * SÖZLEŞME: modülün GİRDİSİ değişince eski hata kutusu kalkar; girdi değişmeden (seçim iptal) kutu KALIR.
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
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com" }),
}));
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
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null, prepareToRecordAsync: () => mockKayitHazirla() }),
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
  // her seçim AYRI küçültülmüş adres (gerçekte manipulateAsync her çağrıda yeni önbellek dosyası yazar)
  manipulateAsync: jest.fn(async (u: string) => ({ uri: `${u}-kucuk.jpg`, base64: "KUCUK64" })),
  SaveFormat: { JPEG: "jpeg" },
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///miyav.m4a", name: "miyav.m4a" }] })),
}));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VT"), documentDirectory: "file:///" }));
const mockKayitHazirla = jest.fn(async () => undefined);

import React from "react";
import { Image } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import i18n from "i18next";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

const kutu = (u: any) => u.queryByTestId("analiz-hata-kutusu");
/** Button'ın çift basış koruması (aynı etiket 400 ms içinde yutulur) ikinci seçimi yutmasın: saat 1 sn ileri. */
function saatIleri() {
  const simdi = Date.now() + 1000;
  jest.spyOn(Date, "now").mockReturnValue(simdi);
}

async function termalReddi() {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 422, json: async () => ({ detail: "Bu görüntü termal kamera görüntüsüne benzemiyor." }) });
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Termal")[0]);
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
  await act(async () => { fireEvent.press(u.getByText("Değerlendir")); });
  await waitFor(() => expect(kutu(u)).not.toBeNull());
  return u;
}

describe("K-b22 #1 — girdi değişince eski analiz hatası kalkar", () => {
  afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

  it("KRİTİK termal: ret → kutu; YENİ görüntü seçilince kutu kalkar (yeni girdi hatalı görünmez), istek gitmeden", async () => {
    const u = await termalReddi();
    const once = (global.fetch as jest.Mock).mock.calls.length;
    require("expo-image-picker").launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///ikinci.jpg" }] });
    saatIleri();
    await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
    expect(kutu(u)).toBeNull();
    expect(u.queryAllByText("Bu görüntü termal kamera görüntüsüne benzemiyor.")).toHaveLength(0);
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(once);
  });

  it("KARŞIT: seçim İPTAL (girdi aynı) → kutu KALIR", async () => {
    const u = await termalReddi();
    const ImagePicker = require("expo-image-picker");
    ImagePicker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: true, assets: [] });
    const secimOnce = ImagePicker.launchImageLibraryAsync.mock.calls.length;
    saatIleri();
    await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
    expect(ImagePicker.launchImageLibraryAsync.mock.calls.length).toBe(secimOnce + 1); // seçici GERÇEKTEN açıldı (iptal edildi)
    expect(kutu(u)).not.toBeNull();
  });

  it("KRİTİK Hastalık: 'en az 2 belirti' kutusu belirti seçilince kalkar", async () => {
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText("Hastalık")[0]);
    await act(async () => { fireEvent.press(u.getByText("Belirtileri değerlendir")); });
    expect(kutu(u)).not.toBeNull();
    expect(u.queryAllByText("Lütfen en az 2 belirti seçin.").length).toBeGreaterThan(0);
    fireEvent.press(u.getByText(i18n.t("ai.hastalik.semptom.kusma")));
    expect(kutu(u)).toBeNull();
  });
});
