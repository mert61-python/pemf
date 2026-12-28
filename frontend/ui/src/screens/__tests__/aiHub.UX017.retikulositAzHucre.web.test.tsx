/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * B6 — UX-017 (istem 136B G5b-4a). ÖLÇÜLEN (yayin 464f3193): retikülosit sayımı 4 hücreden "~%50 — rejeneratif yanıt düşündürebilir"
 * diyordu (hücre sayısına alt sınır yoktu). SÖZLEŞME: sayılan hücre `RETIKULOSIT_ASGARI_HUCRE`'nin (100 — önerilen, [SAHİBE]) altındaysa
 * oran ve yorum VERİLMEZ: "Yalnız N hücre sayıldı — daha geniş alan çekin". Sınır değerler TEST SABİTİ (99 / 100).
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
let mockKip: "veterinarian" | "researcher" | "pet_owner" = "veterinarian";
// "Backend bu makinede mi?" kararı (platform sınırı). Ölçüldü: bu ortamda `URL` RN çoklu-dolgusu, kurucu DEĞİL → gerçek karar HEP false
// (SettingsKabinKamerasiYok.T3_Y190 ile aynı) — kabin dalı için açıkça verilir.
let mockBuMakinede = false;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockBuMakinede }));
let mockHastaNo = 91000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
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
import { ekraniCiz, etiketeBas, metneBas, postlar, Sahne, web, webKur, webSok } from "./KP3_aiHubWebAparati";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);



const foto = (icerik: string) => new File([icerik], "secilen.jpg", { type: "image/jpeg" });
let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(async () => {
  mockHastaNo += 1;
  ozel = () => undefined;
  webKur((y) => ozel(y) as never);
  mockBuMakinede = false;
  s = new Sahne();
  await i18n.changeLanguage("tr");
});
afterEach(async () => {
  await s.sok();
  jest.useRealTimers();
  webSok();
  await i18n.changeLanguage("tr");
});

const govdeMetni = () => document.body.textContent || "";
/** Modülü aç (ev sahibinde modül YOK), `secici` düğmesiyle `dosya`yı seç, `baslat`a her yanıt için bir kez bas. */
async function analizEt(kip: "veterinarian" | "researcher" | "pet_owner", modul: string | null, secici: string, dosya: File,
  baslat: string, uc: string, yanitlar: unknown[], her?: (i: number) => void | Promise<void>) {
  mockKip = kip;
  let n = 0;
  ozel = (y) => (y === uc ? [200, yanitlar[Math.min(n++, yanitlar.length - 1)]] : undefined);
  await ekraniCiz(s);
  if (modul) await etiketeBas(s, T(modul));
  web.dosyaSiradaki = dosya;
  await metneBas(s, T(secici));
  await s.bosalt(4);
  for (let i = 0; i < yanitlar.length; i++) {
    await metneBas(s, T(baslat));
    await s.bosalt(6);
    expect(postlar(uc)).toHaveLength(i + 1);
    await her?.(i);
  }
}

const RET = (ery: number, ret: number) => ({ status: "success", counts: { erythrocyte: ery, "punctate reticulocyte": ret, "aggregate reticulocyte": 0 } });

it("KRİTİK UX-017: 4 hücre (2 + 2) → oran / yorum YOK, 'yalnız 4 hücre sayıldı' + 'daha geniş bir alan çekin'", async () => {
  await analizEt("veterinarian", "ai.modul.retikulosit.ad", "ai.ortak.dosyaSec", foto("R"), "ai.fgs.analiziBaslat", "/ai/vision/reticulocytes", [RET(2, 2)]);
  const g = govdeMetni();
  expect(g).toContain(T("ai.retikulosit.azHucre", { count: 4 }));
  expect(g).toContain(T("ai.retikulosit.azHucreMetin"));
  expect(g).not.toContain(T("ai.retikulosit.yuksek"));
  expect(g).not.toMatch(/%\s?\d/);
});

it("sınır: 99 hücre → oran yok; 100 hücre → oran + yorum AYNEN", async () => {
  await analizEt("veterinarian", "ai.modul.retikulosit.ad", "ai.ortak.dosyaSec", foto("R"), "ai.fgs.analiziBaslat", "/ai/vision/reticulocytes",
    [RET(89, 10), RET(90, 10)], (i) => {
      const g = govdeMetni();
      if (i === 0) {
        expect(g).toContain(T("ai.retikulosit.azHucre", { count: 99 }));
      } else {
        expect(g).not.toContain(T("ai.retikulosit.azHucre", { count: 100 }));
        expect(g).toContain(T("ai.retikulosit.oran", { oran: "10,0" }));
        expect(g).toContain(T("ai.retikulosit.yuksek"));
      }
    });
});

it("KRİTİK (DA-17 PUI-6): 0 hücre → 'hücre bulunamadı' ('Yalnız 0 hücre sayıldı' DENMEZ); EN'de 1 hücre tekil", async () => {
  await analizEt("veterinarian", "ai.modul.retikulosit.ad", "ai.ortak.dosyaSec", foto("R"), "ai.fgs.analiziBaslat", "/ai/vision/reticulocytes",
    [RET(0, 0), RET(1, 0)], (i) => {
      const g = govdeMetni();
      expect(g).toContain(i === 0 ? T("ai.retikulosit.hucreYok") : T("ai.retikulosit.azHucre", { count: 1 }));
      expect(g).not.toContain(T("ai.retikulosit.azHucre", { count: 0 }));
    });
  expect(T("ai.retikulosit.azHucre", { count: 1, lng: "en" })).toBe("Only 1 cell was counted");
});
