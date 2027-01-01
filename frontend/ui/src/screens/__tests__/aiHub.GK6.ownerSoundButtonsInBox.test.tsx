// Author: mertaygn, cglrgrkn
/**
 * YENİ-B11 — telefonda Kedim › Ses açılınca «Kaydı başlat» ekranın altında kalıyordu: görünen yeri basılamayan «Ses kaydedilmedi» kutusu
 * dolduruyordu. Ses yokken düğmeler kutunun İÇİNDE (ağrı bölümündeki «Kamerayı Aç» gibi); izin nedeni düğmenin yanında, izin reddi kutusu
 * alanın üstünde. 2.4.5 göz PC 3: 1366×768 pencerede de aynısı oluyordu → kural her genişlikte ve kayıt sürerken aynı; ses varken düğmeler altta.
 */
let mockMikrofon = true;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null), authHeaders: jest.fn(() => ({})), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "pet_owner", hasAiHub: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "ev@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "ev@x.com" }), useOperatorOptional: () => ({ operatorEmail: "ev@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: false }) }));
let mockHayvan = 0;
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: { id: `b11-${mockHayvan}`, name: "Minnoş" } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: unknown }) => children, OrnekSecici: () => null }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(async () => undefined), uri: "file:///k.m4a", prepareToRecordAsync: jest.fn(async () => undefined) }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: mockMikrofon })),
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: mockMikrofon })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn() }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, within, type RenderAPI } from "@testing-library/react-native";
import i18n from "i18next";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { openSection } from "./aiHubNavigation";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const [KAYDET, YUKLE, DURDUR, DEGERLENDIR] = ["ai.ses.kaydet", "ai.ses.sesYukle", "ai.ses.durdur", "ai.ses.sesiAnalizEt"].map(T);
type Dugum = ReturnType<RenderAPI["getByTestId"]>;

/** Kesik çizgili boş alanın içinde mi? */
const alanda = (n: Dugum): boolean => {
  for (let p: Dugum | null = n; p; p = p.parent) if (StyleSheet.flatten(p.props?.style)?.borderStyle === "dashed") return true;
  return false;
};
/** Ses bölümünün düğmeleri, ekrandaki sırayla: [ad, boş alanın içinde mi]. Aynı düğme iki kez çizilirse iki kez sayılır. */
const dugmeler = (u: RenderAPI) => u.getAllByRole("button")
  .map((b): [string, boolean] => [[KAYDET, YUKLE, DURDUR, DEGERLENDIR].find((ad) => String(b.props.accessibilityLabel).endsWith(ad)) ?? "", alanda(b)])
  .filter(([ad]) => ad);
/** Ekrandaki sıra: kökten aşağı ilk görülüş. */
const sira = (u: RenderAPI, ...testIDs: string[]) => u.UNSAFE_root.findAll((n: Dugum) => typeof n.type === "string" && testIDs.includes(n.props.testID)).map((n: Dugum) => n.props.testID);

const ekran = (width: number, height: number) =>
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });
let simdi = 0;
const bas = async (u: RenderAPI, ad: string) => {
  jest.spyOn(Date, "now").mockReturnValue((simdi += 1000)); // Button'ın çift dokunma koruması
  await act(async () => { fireEvent.press(u.getByText(ad)); });
};
async function sesiAc() {
  const u = render(<AiHubScreen />);
  await act(async () => { openSection(u, "ses"); });
  return u;
}

beforeEach(() => { mockHayvan += 1; mockMikrofon = true; simdi = Date.now(); ekran(390, 844); });
afterEach(() => { jest.restoreAllMocks(); });

it("KRİTİK: telefonda ses yokken «Kaydı başlat» ve «Ses yükle» boş alanın içinde, birer kez", async () => {
  const u = await sesiAc();
  expect(u.queryByText(T("ai.ses.kayitYok"))).not.toBeNull();
  expect(dugmeler(u)).toEqual([[KAYDET, true], [YUKLE, true], [DEGERLENDIR, false]]);
});

it("kayıt sürerken «Durdur» alanın içinde; kayıttan sonra üç düğme dalganın altında, birer kez", async () => {
  const u = await sesiAc();
  await bas(u, KAYDET);
  expect(dugmeler(u).map(([ad]) => ad)).toEqual([DURDUR, YUKLE, DEGERLENDIR]);
  const kayitta = within(u.getByTestId("ses-kayit-alani"));
  expect([DURDUR, YUKLE, DEGERLENDIR].map((ad) => kayitta.queryByText(ad) !== null)).toEqual([true, true, false]);
  await bas(u, DURDUR);
  expect(u.queryByTestId("ses-dalgasi")).not.toBeNull();
  expect(dugmeler(u)).toEqual([[KAYDET, false], [YUKLE, false], [DEGERLENDIR, false]]);
});

it("KRİTİK (PC 3): bilgisayar genişliğinde de düğmeler boş alanın içinde, birer kez", async () => {
  ekran(1366, 768);
  const u = await sesiAc();
  expect(dugmeler(u)).toEqual([[KAYDET, true], [YUKLE, true], [DEGERLENDIR, false]]);
});

it("KRİTİK UX-102: telefonda izin nedeni düğmelerle aynı alanda; ret kutusu alanın üstünde (altta kalsa görünmezdi)", async () => {
  mockMikrofon = false;
  const u = await sesiAc();
  expect(alanda(u.getByTestId("izin-nedeni-mikrofon"))).toBe(true);
  await bas(u, KAYDET);
  expect(alanda(u.getByTestId("izin-kutusu"))).toBe(false);
  expect(sira(u, "izin-kutusu", "izin-nedeni-mikrofon")).toEqual(["izin-kutusu", "izin-nedeni-mikrofon"]);
});

it("UX-102: bilgisayar genişliğinde de neden düğmelerle aynı alanda, ret kutusu alanın üstünde", async () => {
  ekran(1440, 900);
  mockMikrofon = false;
  const u = await sesiAc();
  await bas(u, KAYDET);
  expect(alanda(u.getByTestId("izin-nedeni-mikrofon"))).toBe(true);
  expect(sira(u, "izin-kutusu", "izin-nedeni-mikrofon")).toEqual(["izin-kutusu", "izin-nedeni-mikrofon"]);
});
