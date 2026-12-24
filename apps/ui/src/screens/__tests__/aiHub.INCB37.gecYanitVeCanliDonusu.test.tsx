// Author: mertaygn, cglrgrkn
/**
 * INC-B-37 (4) (erken inceleme B-G5b-4a2 DOG-B / DOG-C). ÖLÇÜLEN: (B) Kedi Organ'da hata kutusu varken canlı kameraya geçilip dönülünce, görüntü
 * yokken ESKİ görüntünün ret iletisi yeniden beliriyordu. (C) analiz sürerken yeni görüntü seçilince önceki görüntünün GEÇ gelen hatası (ve sonucu)
 * yeni görüntünün altında çiziliyordu. SÖZLEŞME: yanıt yalnız BAŞLADIĞI görüntü hâlâ ekrandaysa gösterilir; başarılı analiz yine de kayda gider
 * (D2.E09: başlatılan hastaya).
 */
let mockMode = "veterinarian";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 2000, // askıda kalan yanıtın sayacı süreci açık tutmasın (jest 2 dk kapanmıyordu)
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
import { act, fireEvent, render } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { apiPost } from "@/services/apiClient";

beforeEach(() => {
  mockHastaId += 1;
  mockToast.mockClear();
  (apiPost as jest.Mock).mockClear();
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

const sec = async (u: any, uri: string) => {
  require("expo-image-picker").launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [{ uri }] });
  saatIleri();
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç").pop()); });
};
/** Modülü açar, A görüntüsünü seçer, analizi başlatır; yanıtı elle çözülen söz döner. */
async function ucusta(modul: string, dugme: string) {
  let coz: (v: unknown) => void = () => undefined;
  (global.fetch as jest.Mock).mockImplementationOnce(() => new Promise((c) => { coz = c; }));
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText(modul)[0]);
  await sec(u, "file:///a.jpg");
  await act(async () => { fireEvent.press(u.getByText(dugme)); });
  expect((global.fetch as jest.Mock).mock.calls).toHaveLength(1); // ARA DOĞRULAMA: istek gerçekten uçuşta
  return { u, yanitla: (ok: boolean, govde: object) => act(async () => { coz({ ok, status: ok ? 200 : 422, json: async () => govde }); }) };
}
const RET = "Bu görüntü uygun değil.";
const hataTostlari = () => mockToast.mock.calls.filter((c) => c[1] === "error");
const kayitlar = () => (apiPost as jest.Mock).mock.calls.filter((c) => String(c[0]).includes("/ai/log"));

describe.each([["Termal", "Değerlendir"], ["Kedi Organ", "Değerlendir"]])("%s — uçuştaki analizin geç yanıtı", (modul, dugme) => {
  it("KRİTİK SIRA: yeni görüntü seçildikten SONRA gelen eski ret yeni görüntünün altında gösterilmez", async () => {
    const { u, yanitla } = await ucusta(modul, dugme);
    await sec(u, "file:///b.jpg");
    await yanitla(false, { detail: RET });
    expect(kutu(u)).toBeNull();
    expect(hataTostlari()).toEqual([]);
  });

  it("KRİTİK SIRA: ağ hatası da geç gelirse gösterilmez", async () => {
    let dus: (e: Error) => void = () => undefined;
    (global.fetch as jest.Mock).mockImplementationOnce(() => new Promise((_c, r) => { dus = r; }));
    const u = render(<Ekran />);
    fireEvent.press(u.getAllByLabelText(modul)[0]);
    await sec(u, "file:///a.jpg");
    await act(async () => { fireEvent.press(u.getByText(dugme)); });
    await sec(u, "file:///b.jpg");
    await act(async () => { dus(new Error("ağ")); });
    expect(kutu(u)).toBeNull();
    expect(hataTostlari()).toEqual([]);
  });

  it("KARŞIT: görüntü değişmediyse ret kutuda görünür", async () => {
    const { u, yanitla } = await ucusta(modul, dugme);
    await yanitla(false, { detail: RET });
    expect(kutu(u)).not.toBeNull();
  });

  it("KRİTİK SIRA: eski görüntünün geç SONUCU yeni görüntüde gösterilmez ama kayda gider", async () => {
    const { u, yanitla } = await ucusta(modul, dugme);
    await sec(u, "file:///b.jpg");
    await yanitla(true, { status: "success", n_organs: 7, organs: [], prediction: "healthy", prob: 0.9, image_base64: "ESKISONUC" });
    expect(JSON.stringify(u.toJSON())).not.toContain("ESKISONUC");
    expect(kayitlar()).toHaveLength(1);
  });
});

it("KRİTİK DOG-B: Kedi Organ — hata kutusu canlıya geçip dönünce geri GELMEZ", async () => {
  const { u, yanitla } = await ucusta("Kedi Organ", "Değerlendir");
  await yanitla(false, { detail: RET });
  expect(kutu(u)).not.toBeNull();
  await act(async () => { fireEvent.press(u.getByText("Canlı Kamera")); });
  expect(u.queryAllByText("Canlıyı Durdur")).toHaveLength(1); // ARA DOĞRULAMA: canlı gerçekten başladı
  saatIleri();
  await act(async () => { fireEvent.press(u.getByText("Canlıyı Durdur")); });
  expect(u.queryAllByText("Canlıyı Durdur")).toHaveLength(0); // ARA DOĞRULAMA: canlı gerçekten durdu
  expect(kutu(u)).toBeNull();
});
