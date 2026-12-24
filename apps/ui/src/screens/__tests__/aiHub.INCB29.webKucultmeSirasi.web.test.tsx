/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * INC-B-29 web kolu (Y666): web seçiminde görüntü önce küçültülür (`webIcinKucult`, eşzamansız) — küçültme sürerken seçim düğmeleri ekranda
 * kalır; ikinci seçim yapılır ve ilk küçültme SONRA biterse ilk görüntü değerlendirilip ekrana / Geçmiş'e yazılıyordu (son seçilen değil).
 * SÖZLEŞME: son seçilen kazanır (istek nesli küçültmeyi de kapsar). Düzen `KP3-AiHub-evSahibiWeb` (KP3_aiHubWebAparati) ile aynı.
 */
const mockKucult: { ad: string; coz: (f: File) => void; f: File }[] = [];
jest.mock("@/services/gorselKucult", () => ({
  ...jest.requireActual("@/services/gorselKucult"),
  webIcinKucult: (f: File) => new Promise<File>((coz) => { mockKucult.push({ ad: f.name, coz, f }); }),
}));
jest.mock("react-native", () => jest.requireActual("react-native-web"));
// KP-3 ÖLÇÜM: KP-2 taslağı burada "Test suite failed to run" ile kırmızıydı — gerçek ToastProvider `react-native-safe-area-context`i
// çeker; onun yerel özelliği (NativeSafeAreaContext) react-native-web altında TurboModuleRegistry bulamaz. Platform sınırı → sıfır inset.
jest.mock("react-native-safe-area-context", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    SafeAreaView: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children),
  };
});
let mockHastaNo = 81000;
let mockOturum: { email: string; profile?: { clinic_phone?: string } } = { email: "sahip@ev.com" };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "pet_owner", hasAiHub: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockOturum }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "sahip@ev.com" }),
  useOperatorOptional: () => ({ operatorEmail: "sahip@ev.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp2e-${mockHastaNo}`, name: `Mia-${mockHastaNo}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import { act } from "react";
import i18n from "i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { alanlar, blobMetni, ekraniCiz, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebAparati";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

let ozel: (yol: string, govde: unknown, yontem: string) => any = () => undefined;
let s: Sahne;

beforeEach(async () => {
  mockHastaNo += 1;
  mockOturum = { email: "sahip@ev.com" };
  mockKucult.length = 0;
  ozel = () => undefined;
  webKur((y, g, m) => ozel(y, g, m));
  await AsyncStorage.clear();
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  webSok();
});

const A = new File([new Uint8Array([65])], "a.jpg", { type: "image/jpeg" });
const B = new File([new Uint8Array([66])], "b.jpg", { type: "image/jpeg" });

it("KRİTİK INC-B-29 (web, sıra): A seçildi (küçültme sürüyor) → B seçildi → B'nin küçültmesi önce, A'nınki SONRA biter → yalnız B değerlendirilir", async () => {
  ozel = (y, _g, m) => (m === "POST" && y === "/ai/vision/landmark" ? [200, { status: "success", detected: true, fgs_total: 0 }] : undefined);
  await ekraniCiz(s);
  web.dosyaSiradaki = A;
  await metneBas(s, T("ai.hayvanSahibi.kamerayiAc"));
  web.dosyaSiradaki = B;
  await metneBas(s, T("ai.hayvanSahibi.kamerayiAc")); // küçültme sürerken düğmeler hâlâ ekranda
  expect(mockKucult.map((k) => k.ad)).toEqual(["a.jpg", "b.jpg"]);
  await act(async () => { mockKucult[1].coz(mockKucult[1].f); });
  await act(async () => { mockKucult[0].coz(mockKucult[0].f); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
  const giden = postlar("/ai/vision/landmark");
  expect(giden).toHaveLength(1);
  expect(await blobMetni(alanlar(giden[0].govde).file as File)).toBe("B");
});

it("KARŞIT: tek seçim AYNEN — küçültme bitince değerlendirilir", async () => {
  ozel = (y, _g, m) => (m === "POST" && y === "/ai/vision/landmark" ? [200, { status: "success", detected: true, fgs_total: 0 }] : undefined);
  await ekraniCiz(s);
  web.dosyaSiradaki = A;
  await metneBas(s, T("ai.hayvanSahibi.kamerayiAc"));
  await act(async () => { mockKucult[0].coz(mockKucult[0].f); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
  expect(postlar("/ai/vision/landmark")).toHaveLength(1);
});

it("KRİTİK INC-B-29 (web, galeri / 'Dosya seç' kolu): A seçildi → B seçildi → A'nın küçültmesi SONRA biter → yalnız B değerlendirilir", async () => {
  ozel = (y, _g, m) => (m === "POST" && y === "/ai/vision/landmark" ? [200, { status: "success", detected: true, fgs_total: 0 }] : undefined);
  await ekraniCiz(s);
  web.dosyaSiradaki = A;
  await metneBas(s, T("ai.ortak.dosyaSec"));
  web.dosyaSiradaki = B;
  await metneBas(s, T("ai.ortak.dosyaSec"));
  expect(mockKucult.map((k) => k.ad)).toEqual(["a.jpg", "b.jpg"]);
  await act(async () => { mockKucult[1].coz(mockKucult[1].f); });
  await act(async () => { mockKucult[0].coz(mockKucult[0].f); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
  const giden = postlar("/ai/vision/landmark");
  expect(giden).toHaveLength(1);
  expect(await blobMetni(alanlar(giden[0].govde).file as File)).toBe("B");
});
