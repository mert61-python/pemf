/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #25: bilgisayarda petri / fantom sonucunun CSV'si Raporlar klasörüne yazılır, dosyanın adı ve [Klasörü aç] sonucun altında kalır.
 * ÖLÇÜLEN: dosya İndirilenler'e düşüyordu, nereye gittiği hiçbir yerde yazmıyordu. GERÇEK: AiHubScreen, resultExport, apiClient. SAHTE en
 * alt katta (KP3_aiHubWebRig).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaProvider: ({ children }: { children?: unknown }) => children,
    SafeAreaView: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children),
  };
});
const mockKip = "researcher";
let mockHastaNo = 91000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `kp3h-${mockHastaNo}`, name: `Tekir-${mockHastaNo}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("@/hooks/useResponsive", () => {
  const gercek = jest.requireActual("@/hooks/useResponsive");
  return { ...gercek, useResponsive: () => ({ ...gercek.useResponsive(), isCompact: false, width: 1440, height: 900, contentWidth: 1100, shellKind: "sidebar" }) };
});
/** Bu ortamda `URL` kurucu değil → gerçek karar hep "başka makine" der; burada açıkça verilir. */
let mockBuMakinede = true;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockBuMakinede }));
jest.mock("@/components/UpgradeModal", () => ({ UpgradeModal: () => null }));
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

import i18n from "i18next";
import { ekraniCiz, etiketeBas, ileti, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  mockBuMakinede = true;
  webKur((yol) => ozel(yol) as never);
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  webSok();
});

const satir = () => document.querySelector('[data-testid="sonuc-csv-kaydedildi"]');
const KAYIT = "/history/csv_kaydet";
const kuyu = (well_id: string, label: string) => ({ well_id, label, centroid_cabin_mm: [1, 2, 3], area_mm2: 150.5 });
const PETRI = { status: "success", success: true, method: "plate_grid", wells: [kuyu("A1", "healthy"), kuyu("A2", "cancer")] };

/** Fotoğraf seç + değerlendir; `kayit` CSV ucunun yanıtı. */
async function petriSonucu(kayit: () => unknown, sonuc: object = PETRI) {
  ozel = (yol) => (yol === "/ai/vision/em_petri" ? [200, sonuc] : yol === KAYIT ? kayit() : undefined);
  await ekraniCiz(s);
  await etiketeBas(s, T("ai.modul.petriKuyu.ad"));
  await degerlendir();
}
async function degerlendir() {
  web.dosyaSiradaki = new File(["F"], "secilen.jpg", { type: "image/jpeg" });
  await metneBas(s, T("ai.ortak.dosyaSec"));
  await s.bosalt(4);
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(6);
}
async function csvyeBas() {
  await metneBas(s, T("ai.disaAktar.csvIndir"));
  await s.bosalt(4);
}

it("KRİTİK: tablo sunucuya yazdırılır; dosyanın adı + [Klasörü aç] ekranda kalır ve Raporlar klasörünü açar", async () => {
  await petriSonucu(() => [200, { status: "success", ad: "petri-kuyular_7.csv", yol: "C:/Raporlar/petri-kuyular_7.csv" }]);
  expect(satir()).toBeNull();
  await csvyeBas();
  const govde = postlar(KAYIT)[0].govde as { ad: string; metin: string };
  expect(govde.ad).toBe("petri-kuyular.csv");
  expect(govde.metin).toContain("A2;");
  expect(govde.metin).toContain("150,5");
  expect(satir()!.textContent).toContain(T("seans.indir.raporlaraKaydedildiYalin", { ad: "petri-kuyular_7.csv" }));
  expect(ileti()).toBeNull();
  await etiketeBas(s, T("seans.indir.klasoruAcEtiketi"));
  expect(postlar("/history/raporlar_klasoru/ac")).toHaveLength(1);
});

it("KRİTİK: tablo değişince (dil → ayraç) eski dosyanın satırı kalkar — yazılmamış tablo 'kaydedildi' görünmez", async () => {
  await petriSonucu(() => [200, { status: "success", ad: "petri-kuyular.csv" }]);
  await csvyeBas();
  expect(satir()).not.toBeNull();
  const { act } = require("react");
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(satir()).toBeNull();
});

it("KRİTİK: yazılamazsa sunucunun nedeni gösterilir, 'kaydedildi' satırı çıkmaz", async () => {
  await petriSonucu(() => [500, { detail: "Diskte yer yok." }]);
  await csvyeBas();
  expect(ileti()).toContain("Diskte yer yok.");
  expect(satir()).toBeNull();
});
