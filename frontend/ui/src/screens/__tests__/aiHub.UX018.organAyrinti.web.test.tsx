/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * B6 — UX-018 (istem 136B G5b-4a). ÖLÇÜLEN (yayin 464f3193): organ sonucu "TEKNİK: POZ SPHİNX · PNP 100PX" + 10 satır koordinatla açılıyor;
 * "güvenilir şekilde konumlandı" EN İYİ organın güveniyle deniyordu (sentetik test görüntüsüne de). SÖZLEŞME: "güvenilir" yalnız EN DÜŞÜK
 * organ güveni ≥ %60 iken; koordinatlar + teknik satır "Ayrıntı ▸" katında (kapalı başlar); organ adları + güven çubukları görünür.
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
import { localeUpperCase } from "@/utils/localeUpperCase";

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

const ORGAN = (r1: number, r2: number) => ({ status: "success", n_organs: 2, pose_type: "epnp", pnp_residual_px: 1.2, image_base64: "QUJD",
  organs: [{ name: "kalp", reliability: r1, coord_cabin_cm: [1, 2, 3] }, { name: "akciger_sag", reliability: r2, coord_3d_cm: [4, 5, 6] }] });

it("KRİTİK UX-018: en iyi organ %90 ama biri %30 → 'güvenilir' DENMEZ (düşük güven metni)", async () => {
  await analizEt("veterinarian", "ai.modul.kediOrgan.ad", "ai.ortak.dosyaSec", foto("O"), "ai.organ.analiziBaslat", "/ai/vision/cat_organ", [ORGAN(0.9, 0.3)]);
  expect(govdeMetni()).toContain(T("ai.organ.dusukGuven"));
  expect(govdeMetni()).not.toContain(T("ai.organ.guvenilir"));
});

it("KARŞIT: bütün organlar ≥ %60 → 'güvenilir'", async () => {
  await analizEt("veterinarian", "ai.modul.kediOrgan.ad", "ai.ortak.dosyaSec", foto("O"), "ai.organ.analiziBaslat", "/ai/vision/cat_organ", [ORGAN(0.9, 0.6)]);
  expect(govdeMetni()).toContain(T("ai.organ.guvenilir"));
});

it("KRİTİK UX-018: koordinatlar + teknik satır 'Ayrıntı ▸' katında — kapalı başlar, açılır, kapanır; organ adları HER ZAMAN görünür", async () => {
  await analizEt("veterinarian", "ai.modul.kediOrgan.ad", "ai.ortak.dosyaSec", foto("O"), "ai.organ.analiziBaslat", "/ai/vision/cat_organ", [ORGAN(0.9, 0.6)]);
  const teknik = T("ai.organ.teknik", { poz: "epnp", pnp: "1.2px" });
  expect(govdeMetni()).not.toContain(teknik);
  expect(govdeMetni()).not.toContain("(1.0, 2.0, 3.0) cm");
  expect(govdeMetni()).not.toContain(T("ai.organ.koordinatNotu"));
  expect(govdeMetni()).toContain(localeUpperCase(T("ai.organ.ayrintiAc")));
  await metneBas(s, localeUpperCase(T("ai.organ.ayrintiAc")));
  expect(govdeMetni()).toContain(teknik);
  expect(govdeMetni()).toContain("(1.0, 2.0, 3.0) cm");
  expect(govdeMetni()).toContain(T("ai.organ.koordinatNotu"));
  await metneBas(s, localeUpperCase(T("ai.organ.ayrintiKapat")));
  expect(govdeMetni()).not.toContain(teknik);
});

it("eski / GPU profili yanıtı poz ve PnP taşımıyorsa teknik satır '?' / '—' der (0 uydurulmaz)", async () => {
  const { pose_type: _p, pnp_residual_px: _r, ...eksik } = ORGAN(0.9, 0.6);
  await analizEt("veterinarian", "ai.modul.kediOrgan.ad", "ai.ortak.dosyaSec", foto("O"), "ai.organ.analiziBaslat", "/ai/vision/cat_organ", [eksik]);
  await metneBas(s, localeUpperCase(T("ai.organ.ayrintiAc")));
  expect(govdeMetni()).toContain(T("ai.organ.teknik", { poz: "?", pnp: "—" }));
});

it.each(["tr", "en"])("KRİTİK (DA-17 PUI-2 · %s): sonuç metni konumların / puanların kapalı katta olduğunu düğmenin GERÇEK adıyla söyler", (dil) => {
  const kat = (k: string) => T(k, { lng: dil }).split(" —")[0]; // "Ayrıntı ▸" / "Details ▸"
  expect(kat("ai.organ.ayrintiAc")).toMatch(/▸$/);
  expect(T("ai.organ.guvenilir", { lng: dil })).toContain(`"${kat("ai.organ.ayrintiAc")}"`);
  expect(T("ai.fgs.hafif.nokta1", { lng: dil })).toContain(`"${kat("ai.fgs.ayrintiAc")}"`);
  for (const k of ["ai.organ.guvenilir", "ai.fgs.hafif.nokta1"]) expect(T(k, { lng: dil })).not.toMatch(/aşağı|below/i);
});
