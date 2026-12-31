/**
 * @jest-environment jsdom
 */
/**
 * TG 5 — değerlendirme bitince sayfa sonucun başına kayar (sonuç, fotoğrafın ve düğmelerin altında ekranın dışında kalıyordu).
 * Kaydırıcı kabuğundur (`ScrollToContext`); burada çağrının HEDEFİ ölçülür. Beklerken ve yeni fotoğraf seçilince sayfa oynamaz; hatada yalnız
 * hata kutusu görünmüyorsa ona gider (`ifHidden`, 2.4.5 #20).
 */
const mockKaydir = jest.fn();
jest.mock("@/context/ScrollToContext", () => {
  const { useEffect, useRef } = require("react");
  return {
    PAGE_START: "sayfa başı",
    useScrollTo: () => mockKaydir,
    useBringIntoView: (yanit: object | null) => {
      const kutu = useRef(null);
      useEffect(() => { if (yanit) mockKaydir(kutu.current, { ifHidden: true }); }, [yanit]);
      return kutu;
    },
  };
});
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
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => false }));
let mockHastaNo = 244000;
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockKip, hasAiHub: mockKip !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "dr@klinik.com" }),
  useOperatorOptional: () => ({ operatorEmail: "dr@klinik.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: `da4-${mockHastaNo}`, name: `Tekir-${mockHastaNo}` } }),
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
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({
  canceled: false, assets: [{ uri: "blob:yok", name: mockDosyaAdi, file: new File(["TIF"], mockDosyaAdi) }] })) }));
let mockDosyaAdi = "0sa.tif";
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(), selectionAsync: jest.fn(),
  ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import i18n from "i18next";
import { readFileSync } from "fs";
import { resolve } from "path";
import { ekraniCiz, etiketeBas, metneBas, Sahne, web, webKur, webSok } from "./KP3_aiHubWebRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

let s: Sahne;
let ozel: (yol: string) => unknown = () => undefined;
beforeEach(() => {
  mockHastaNo += 1;
  mockKaydir.mockClear();
  ozel = () => undefined;
  webKur((y) => ozel(y) as never);
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  webSok();
});
/** Kaydırılan işaretin sonuç kutusunun İÇİNDE, en başında olduğunu döner. */
const hedefKutusu = (cagri: number) => {
  const isaret = mockKaydir.mock.calls[cagri][0] as HTMLElement;
  const kutu = isaret.parentElement as HTMLElement;
  expect(document.body.contains(isaret)).toBe(true);
  expect(kutu.firstElementChild).toBe(isaret);
  return kutu;
};
/** Modül açılınca sayfa başa gelir (2.4.5, `aiHub.S245.moduleOpensAtTop`); burada ondan SONRAKİ kaymalar sayılır. */
async function termaliAc() {
  await etiketeBas(s, T("ai.modul.termal.ad"));
  expect(mockKaydir.mock.calls.pop()).toEqual(["sayfa başı"]);
}
async function fotografSec() {
  web.dosyaSiradaki = new File(["KARE"], "secilen.jpg", { type: "image/jpeg" });
  await metneBas(s, T("ai.ortak.dosyaSec"));
  await s.bosalt(4);
}

it("KRİTİK: termal sonucu gelince sayfa sonuç kutusunun başına BİR KEZ kayar; aynı sonuç yeniden çizilince oynamaz, yeni sonuçta yine kayar", async () => {
  ozel = (y) => (y === "/ai/vision/thermal" ? [200, { status: "success", prediction: { label: "Healthy", confidence: 0.9 } }] : undefined);
  await ekraniCiz(s);
  await termaliAc();
  await fotografSec();
  expect(mockKaydir).not.toHaveBeenCalled(); // fotoğraf seçmek kaydırmaz
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(6);
  expect(mockKaydir).toHaveBeenCalledTimes(1);
  expect(hedefKutusu(0).textContent).toContain(T("ai.termal.anormallikYokMetin"));
  await s.bosalt(6);
  expect(mockKaydir).toHaveBeenCalledTimes(1);
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(6);
  expect(mockKaydir).toHaveBeenCalledTimes(2);
  // ekrandan çıkıp dönünce bellekten gelen AYNI sonuç yerinde durur, sayfa oynamaz
  await s.sok();
  s = new Sahne();
  await ekraniCiz(s);
  if (!document.body.textContent?.includes(T("ai.termal.anormallikYokMetin"))) await termaliAc();
  expect(document.body.textContent).toContain(T("ai.termal.anormallikYokMetin"));
  expect(mockKaydir).toHaveBeenCalledTimes(2);
});

it("KRİTİK: sonuç, kullanıcı modül listesindeyken gelirse modül açılınca son kayma sayfanın başına değil sonucadır (2.4.5)", async () => {
  let bitir: (yanit: unknown) => void = () => {};
  ozel = (y) => (y === "/ai/vision/thermal" ? [200, new Promise((coz) => { bitir = coz; })] : undefined);
  await ekraniCiz(s);
  await termaliAc();
  await fotografSec();
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.testIdTikla("modul-geri");
  bitir({ status: "success", prediction: { label: "Healthy", confidence: 0.9 } });
  await s.bosalt(8);
  mockKaydir.mockClear();
  await etiketeBas(s, T("ai.modul.termal.ad"));
  expect(mockKaydir.mock.calls[0]).toEqual(["sayfa başı"]);
  expect(mockKaydir).toHaveBeenCalledTimes(2);
  expect(hedefKutusu(1).textContent).toContain(T("ai.termal.anormallikYokMetin"));
});

it("KRİTİK: hayvan sahibinin yüz fotoğrafında da sonuç kartına kayar", async () => {
  mockKip = "pet_owner";
  ozel = (y) => (y === "/ai/vision/landmark" ? [200, { status: "success", detected: true, fgs_score: 1, fgs_band: "yok", confidence: 0.9 }] : undefined);
  await ekraniCiz(s);
  mockKaydir.mockClear(); // YENİ-B13: Kedim yeni hayvanla açılınca sayfa başa döner; burada fotoğraftan SONRAKİ kayma sayılır
  await fotografSec();
  await s.bosalt(6);
  expect(mockKaydir).toHaveBeenCalledTimes(1);
  hedefKutusu(0);
  mockKip = "veterinarian";
});

it("hata gelince sayfa sonuca gitmez; yalnız görünmüyorsa hata kutusuna gider", async () => {
  ozel = (y) => (y === "/ai/vision/thermal" ? [503, { detail: "Yapay zekâ kurulu değil." }] : undefined);
  await ekraniCiz(s);
  await termaliAc();
  await fotografSec();
  await metneBas(s, T("ai.fgs.analiziBaslat"));
  await s.bosalt(6);
  expect(mockKaydir).toHaveBeenCalledTimes(1);
  expect(mockKaydir.mock.calls[0][1]).toEqual({ ifHidden: true });
  expect((mockKaydir.mock.calls[0][0] as HTMLElement).getAttribute("data-testid")).toBe("analiz-hata-kutusu");
});

it("kaynakta sonuç çizen HER kart aynı sonuç panelinden geçer; panel kaydırma işaretini taşır (yeni modül işaretsiz eklenirse kırmızı)", () => {
  const kaynak = readFileSync(resolve(__dirname, "../AiHubScreen.tsx"), "utf8").replace(/\r\n/g, "\n"); // Windows çekiminde CRLF
  const panel = /\nfunction SonucPaneli\([\s\S]*?\n}\n/.exec(kaynak)![0];
  expect(panel.match(/<ResultAnchor of=\{sonuc\} \/>/g)).toHaveLength(1);
  expect(kaynak.match(/<ResultAnchor/g)).toHaveLength(1);
  expect(kaynak.match(/<ResultPanel\b/g)).toHaveLength(1); // paneli atlayan sonuç kartı yok
  expect(panel).toContain("<ResultPanel");
});
