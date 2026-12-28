// Author: mertaygn, cglrgrkn
/**
 * INC-D-4 (Y585, D:G5-M K-d3 / K-d4 — UX-075 / 077 kalanı, B dosyaları): ev sahibi ilk ekranındaki "Kamerayı Aç" düğmesi beyaz yazıyı
 * `colors.primary` zeminde çiziyordu (≈ 3,2 : 1 — WCAG AA 4,5 : 1 altı). SÖZLEŞME: ÇİZİLEN yazı ile ÇİZİLEN zemin ≥ 4,5 : 1 ve düğme
 * ekranın asıl işidir (`colors.accent` zemin, `colors.onAccent` yazı).
 */
let mockMode: "veterinarian" | "researcher" | "pet_owner" = "pet_owner";
let mockAd = "Pamuk";
let mockHastaNo = 72000;
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }),
}));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true, realtime: false }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigate: jest.fn(), navigateTo: jest.fn(), setAiProModeli: jest.fn(),
    selectedPatient: { id: `ux052-${mockHastaNo}`, name: mockAd },
  }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
const mockKamera = {
  izinli: true,
  izinIste: jest.fn(async () => ({ granted: false })),
};
jest.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: mockKamera.izinli }, mockKamera.izinIste],
}));
const mockKaydedici = {
  record: jest.fn(),
  stop: jest.fn(async () => undefined),
  prepareToRecordAsync: jest.fn(async () => undefined),
  uri: "file:///kayit-yerel.m4a" as string | null,
};
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => mockKaydedici,
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(async () => undefined),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VTNjQ=") }));

import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as Audio from "expo-audio";

import { AiHubScreen } from "@/screens/AiHubScreen";
import { ToastProvider } from "@/components/ui/ToastProvider";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

type Istek = { yol: string; init: { method?: string; body?: any } };
let istekler: Istek[] = [];
let mockYanitlar: Record<string, () => unknown> = {};
const yanit = (veri: unknown, durum = 200) => ({
  ok: durum < 400, status: durum, json: async () => veri, text: async () => JSON.stringify(veri),
  headers: { get: () => "application/json" },
});

/** RN FormData parçaları (`_parts`) → [ad, değer] listesi. */
function parcalar(govde: any): [string, any][] {
  return Array.isArray(govde?._parts) ? (govde._parts as [string, any][]) : [];
}
/** RN'nin GERÇEK çok parçalı serileştiricisinin (`getParts`) `file` parçası — cihazda telden giden başlıklar. */
function dosyaParcasi(govde: any): any {
  return typeof govde?.getParts === "function" ? govde.getParts().find((p: any) => p.fieldName === "file") : undefined;
}

// ⚠️ Jest'in node ortamındaki küresel `FormData` (undici) RN dosya nesnesini "[object Object]" dizgesine çevirir (ölçüldü) — cihazdaki
// davranış DEĞİL. Platform katı en altta: RN'nin kendi FormData sınıfı (cihazda çalışan) küresele konur, sonda geri alınır.
const RNFormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
let eskiFormData: unknown;
beforeAll(() => {
  eskiFormData = (global as any).FormData;
  (global as any).FormData = RNFormData;
});
afterAll(() => {
  (global as any).FormData = eskiFormData;
});
function postlar(yol: string): Istek[] {
  return istekler.filter((i) => i.yol === yol && (i.init.method || "GET") === "POST");
}

// Ürünün `Button`'ı aynı etiketin 400 ms içindeki ikinci basışını yutar (Date.now) → testler saati ileri alır (gerçek bekleme YOK).
let kayma = 0;
const gercekSimdi = Date.now.bind(Date);
function saatiIlerlet() {
  kayma += 1000;
}

beforeEach(() => {
  mockMode = "pet_owner";
  mockAd = "Pamuk";
  mockHastaNo += 1;
  mockKamera.izinli = true;
  mockKamera.izinIste.mockReset().mockResolvedValue({ granted: false });
  mockKaydedici.record.mockReset();
  mockKaydedici.stop.mockReset().mockResolvedValue(undefined);
  mockKaydedici.prepareToRecordAsync.mockReset().mockResolvedValue(undefined);
  mockKaydedici.uri = "file:///kayit-yerel.m4a";
  (Audio.setAudioModeAsync as jest.Mock).mockReset().mockResolvedValue(undefined);
  (Audio.requestRecordingPermissionsAsync as jest.Mock).mockReset().mockResolvedValue({ granted: true });
  (ImagePicker.launchCameraAsync as jest.Mock).mockReset();
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReset();
  (ImageManipulator.manipulateAsync as jest.Mock).mockReset();
  (DocumentPicker.getDocumentAsync as jest.Mock).mockReset();
  (FileSystemLegacy.readAsStringAsync as jest.Mock).mockReset().mockResolvedValue("U0VTNjQ=");
  istekler = [];
  mockYanitlar = {};
  kayma = 0;
  jest.spyOn(Date, "now").mockImplementation(() => gercekSimdi() + kayma);
  global.fetch = jest.fn(async (url: unknown, init: any = {}) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "");
    istekler.push({ yol, init });
    const f = mockYanitlar[yol.split("?")[0]];
    if (f) return f();
    if (yol.startsWith("/ai/log")) return yanit({ status: "success", data: [] });
    return yanit({});
  }) as unknown as typeof fetch;
});
afterEach(() => {
  (Date.now as unknown as jest.SpyInstance).mockRestore?.();
});

async function bosalt(n = 6) {
  for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); });
}

function ciz() {
  return render(
    <ToastProvider>
      <AiHubScreen />
    </ToastProvider>,
  );
}

/** Düğmeye bas. Aynı metin ipucu satırında da geçebilir (Kedi Organ: "… **Fotoğraf Çek** …") → düğme EN SONDAKİ eşleşmedir. */
async function bas(u: ReturnType<typeof render>, metin: string) {
  saatiIlerlet();
  const hepsi = u.getAllByText(metin);
  await act(async () => { fireEvent.press(hepsi[hepsi.length - 1]); });
  await bosalt();
}

async function moduluAc(u: ReturnType<typeof render>, ad: string) {
  await act(async () => { fireEvent.press(u.getAllByLabelText(ad)[0]); });
  await bosalt();
}

const metinSirasi = (u: ReturnType<typeof render>, metin: string) => JSON.stringify(u.toJSON()).indexOf(metin);
const KUCUK = { uri: "file:///pamuk-kucuk.jpg", base64: "UEFNVUs=" };
const galeridenSec = async (u: ReturnType<typeof render>) => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///pamuk.jpg" }] });
  (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue(KUCUK);
  fireEvent.press(u.getByTestId("pet-galeri"));
  await bosalt();
};


import { StyleSheet } from "react-native";
import { colors } from "@/theme/tokens";

/** WCAG 2.x bağıl parlaklık → iki rengin kontrastı. */
const parlaklik = (renk: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(renk.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: string, b: string) => {
  const [koyu, acik] = [parlaklik(a), parlaklik(b)].sort((x, y) => x - y);
  return (acik + 0.05) / (koyu + 0.05);
};

it("KRİTİK INC-D-4: 'Kamerayı Aç' yazısı zemininde AA kontrastını (4,5 : 1) geçer", async () => {
  const u = ciz();
  await bosalt();
  const zemin = StyleSheet.flatten(u.getByTestId("pet-kamera").props.style).backgroundColor as string;
  const yazi = StyleSheet.flatten(within(u.getByTestId("pet-kamera")).getByText(T("ai.hayvanSahibi.kamerayiAc")).props.style).color as string;
  expect([zemin, yazi]).toEqual([colors.accent, colors.onAccent]);
  expect(kontrast(yazi, zemin)).toBeGreaterThanOrEqual(4.5);
  expect(kontrast("#FFFFFF", "#4E9A97")).toBeLessThan(4.5); // ölçü boşa düşmesin
});
