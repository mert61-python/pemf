/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * YENİ-B13 — telefonda Kedim'de hayvan seçilince (ya da yeni hayvan kaydedilip dönülünce) bölüm 361 nokta aşağıdan açılıyordu.
 * Neden: kaydırıcı kabuğundur ve içerik değişince yerinde kalır; seçici sayfanın altında, kayıt düğmesi formun sonunda.
 * GERÇEK: AppShell'in kaydırıcısı, ScrollToContext, AppNavProvider, PatientGate / seçici, AiHubScreen, tanıtım deposu. SAHTE: ağ, canlı veri.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/domain/PairingQrScanner", () => ({ PairingQrScanner: () => null }));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), prepareToRecordAsync: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(), requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(), documentDirectory: "file:///" }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon() }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ connectionQuality: "live", unreadCount: 0, reconnect: jest.fn(), wsConnected: true, snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } } }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "pet_owner", hasAiHub: false, isExpert: false, isResearcher: false, setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn(), session: { email: "ev@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "ev@x.com" }), useOperatorOptional: () => ({ operatorEmail: "ev@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false, realtime: false }) }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "2.4.4" } } }));

import React, { act, useState } from "react";
import i18n from "i18next";
import { AppShell } from "@/components/ui/AppShell";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { AiHubScreen } from "@/screens/AiHubScreen";
import type { RouteKey } from "@/types/domain";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu } from "@/tutorial/tourCard";
import { Sahne } from "../../context/__tests__/operatorRig";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const HAYVANLAR = [
  { id: "h1", name: "Pamuk", species: "Kedi", operator_email: "ev@x.com" },
  { id: "h2", name: "Mia", species: "Kedi", operator_email: "ev@x.com" },
];
let s: Sahne;
let nav: ReturnType<typeof useAppNav>;
let git: (r: RouteKey) => void;

/** Kabuk hep takılı, ekran rotayla değişir (PemfApp gibi). */
function Uygulama() {
  const [rota, setRota] = useState<RouteKey>("ai");
  git = setRota;
  return (
    <AppNavProvider navigateTo={setRota} profil="pet_owner" route={rota}>
      <Yakala />
      <AppShell activeRoute={rota} onRouteChange={setRota}>{rota === "ai" ? <AiHubScreen /> : null}</AppShell>
    </AppNavProvider>
  );
}
function Yakala() { nav = useAppNav(); return null; }

const otur = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const yap = async (f: () => void) => { await act(async () => { f(); }); await otur(); };
/** Kabuğun içerik kaydırıcısı: ekranın dikey kayan atası. */
const kaydirici = (): HTMLElement => {
  let el = document.querySelector<HTMLElement>('[data-testid="pet-baslik"], [data-testid="ev-sahibi-tanitim"]')!;
  while (getComputedStyle(el).overflowY !== "auto") el = el.parentElement!;
  return el;
};
const bolum = () => document.querySelector('[data-testid^="pet-bolum-"]')?.getAttribute("data-testid");

let bagi: () => void;
beforeEach(async () => {
  global.fetch = jest.fn(async (url: unknown) => {
    const veri = /\/patients/.test(String(url)) ? { data: HAYVANLAR } : { status: "success", data: [] };
    return { ok: true, status: 200, json: async () => veri, text: async () => JSON.stringify(veri), headers: { get: () => "application/json" } };
  }) as unknown as typeof fetch;
  (Element.prototype as unknown as { scroll: unknown }).scroll = function (this: Element, to: { top: number }) { this.scrollTop = to.top; };
  bagi = tanitimDeposu.seridiBagla();
  s = new Sahne();
  await s.ciz(<Uygulama />);
  await otur();
});
afterEach(async () => {
  await yap(() => nav.setSelectedPatient(null));
  bagi();
  await s.sok();
  delete (Element.prototype as unknown as { scroll?: unknown }).scroll;
});

it("KRİTİK: üçüncü kartın altındaki seçiciden hayvan seçilince belirti bölümü başından görünür", async () => {
  await s.tikla(T("ai.tanitim.belirti.baslik"));
  await otur();
  kaydirici().scrollTop = 361;
  await s.tikla(T("hasta.kapi.secEtiketi", { name: "Mia" }));
  await otur();
  expect(bolum()).toBe("pet-bolum-belirti");
  expect(kaydirici().scrollTop).toBe(0);
});

it("KRİTİK: başka ekranda kaydedilen (seçilen) yeni hayvanla Kedim'e dönülünce bölüm başından görünür", async () => {
  const kap = kaydirici();
  await yap(() => git("patients"));
  kap.scrollTop = 240; // formun sonundaki «Kaydet»
  await yap(() => { nav.setSelectedPatient({ id: "h3", name: "Boncuk", kendiliginden: "pet_owner" }); git("ai"); });
  expect(bolum()).toBe("pet-bolum-yuz");
  expect(kaydirici()).toBe(kap);
  expect(kap.scrollTop).toBe(0);
});

it("KARŞIT: hayvan aynıyken kullanıcının yeri değişmez — bölüm değiştirme, hayvanın bilgisi tazelenmesi; ekrandan çıkıp dönünce sayfa baştan (YENİ-B18)", async () => {
  await yap(() => nav.setSelectedPatient({ id: "h2", name: "Mia" }));
  kaydirici().scrollTop = 200;
  await s.testIdTikla("pet-ses-baslik");
  await otur();
  expect(kaydirici().scrollTop).toBe(200);
  await yap(() => nav.refreshSelectedPatient!({ id: "h2", name: "Mia Hanım" }));
  expect(kaydirici().scrollTop).toBe(200);
  await yap(() => git("patients"));
  await yap(() => git("ai"));
  expect(bolum()).toBe("pet-bolum-ses");
  expect(kaydirici().scrollTop).toBe(0);
  // başka hayvana geçince yine baştan (kimliği henüz gelmemiş kayıtta ad ayırır)
  await yap(() => nav.setSelectedPatient({ name: "Kimliksiz" }));
  expect(kaydirici().scrollTop).toBe(0);
  kaydirici().scrollTop = 200;
  await yap(() => nav.setSelectedPatient({ id: "h1", name: "Pamuk" }));
  expect(kaydirici().scrollTop).toBe(0);
});

it("KARŞIT: tanıtım hayvanı kendisi seçer ve hedefine kendisi kaydırır → sayfa oynamaz; tanıtım kapanınca da", async () => {
  await yap(() => nav.setSelectedPatient({ id: "h2", name: "Mia" }));
  kaydirici().scrollTop = 200;
  await yap(() => { expect(tanitimDeposu.ac(null)).toBeNull(); });
  await yap(() => nav.setSelectedPatient({ id: ORNEK_HASTA_KIMLIGI, name: "Pamuk (örnek)" }));
  expect(bolum()).toBe("pet-bolum-yuz");
  expect(kaydirici().scrollTop).toBe(200);
  await yap(() => tanitimDeposu.kapat("kullanici"));
  expect(nav.selectedPatient?.id).toBe("h2");
  expect(kaydirici().scrollTop).toBe(200);
});
