// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-2 (gerçek kullanıcı denemesi A15): uzun analiz hatası 20 saniyeye dek ekranda duruyor; bu sırada yeni analiz başarılı olsa da
 * eski hata sonucun üstünde kalıyor, "Panoya kopyalandı" hiç görünmüyordu. Yeni analiz başlayınca ÖNCEKİ analizin hatası kalkar.
 * Araya giren güvenlik iletisi (durdurma doğrulanamadı) hiçbir analizle kapanmaz.
 */
jest.mock("@/utils/resultExport", () => ({ ...jest.requireActual("@/utils/resultExport"), panoyaKopyala: jest.fn(async () => "kopyalandi") }));
let mockMode = "researcher";
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" } }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 9100;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `GK6-${mockHastaId}` } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///g.jpg", base64: "G64", file: null }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///g-kucuk.jpg", base64: "G64" })),
}));

import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { AiHubScreen } from "@/screens/AiHubScreen";
import { emitToast } from "@/services/toastBridge";
import { actionButton } from "./aiHubNavigation";

const FANTOM = {
  status: "success", success: true, method: "coil_ring", mm_per_px: 0.31, n_tumor: 1, image_base64: "OUT64", reliable: true,
  tumor_regions: [{ tumor_id: "T1", centroid_cabin_mm: [1, 2, 3], area_mm2: 10, area_px: 100 }],
  pemf_kapisi: { surulebilir: true, pemf_gecerli: true, nedenler: [], eylem: "", mesajlar: [], varsayimlar: [] },
};
const HASTALIK = { status: "success", results: [{ disease: "Gastroenteritis", probability: 0.8 }] };
const GUVENLIK = "Durdurma doğrulanamadı — ACİL DURDUR'a basın";

/** Analiz uçlarının sıradaki yanıtı (kayıt ucu ve ötekiler hep başarılı). */
let analizYaniti: { durum: number; veri: unknown };
let kayma = 0;
const gercekSimdi = Date.now.bind(Date);
beforeEach(() => {
  mockHastaId += 1;
  kayma = 0;
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  jest.spyOn(Date, "now").mockImplementation(() => gercekSimdi() + kayma);
  global.fetch = jest.fn(async (url: unknown) => {
    const analiz = /\/ai\/(cv|vision|disease|fantom|phantom)/.test(String(url)) && !String(url).includes("/ai/log");
    const { durum, veri } = analiz ? analizYaniti : { durum: 200, veri: { status: "success", id: 5 } };
    return { ok: durum < 400, status: durum, headers: { get: () => null }, json: async () => veri, text: async () => JSON.stringify(veri) };
  }) as unknown as typeof fetch;
});
afterEach(() => jest.restoreAllMocks());

const bosalt = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
type U = ReturnType<typeof render>;
const bas = async (dugme: Parameters<typeof fireEvent.press>[0]) => {
  kayma += 1000; // `Button` aynı etiketin 400 ms içindeki ikinci basışını yutar
  await act(async () => { fireEvent.press(dugme); });
  await bosalt();
};
/** Ekrandaki bildirimin metni (kalıcı hata kutusu `alert` değildir). */
const bildirim = (u: U): string | null => {
  const [kutu] = u.UNSAFE_queryAllByProps({ accessibilityRole: "alert" }).filter((n) => typeof n.type === "string");
  return kutu ? within(kutu).getByText(/./).props.children : null;
};

async function ac(mod: string, modul: string): Promise<U> {
  mockMode = mod;
  const u = render(<ToastProvider><AiHubScreen /></ToastProvider>);
  await bas(u.getAllByLabelText(modul)[0]);
  return u;
}
async function hataliFantom(): Promise<U> {
  const u = await ac("researcher", "Fantom Tümör");
  await bas(u.getAllByText("Galeriden Seç")[0]);
  analizYaniti = { durum: 422, veri: { detail: "Kabin halkası bulunamadı. Kamerayı yeniden yerleştirin." } };
  await bas(actionButton(u, "Değerlendir"));
  expect(bildirim(u)).toContain("Kabin halkası bulunamadı");
  analizYaniti = { durum: 200, veri: FANTOM };
  return u;
}

it("KRİTİK: yeni analiz başlayınca eski hata kalkar; 'Panoya kopyalandı' görünür", async () => {
  const u = await hataliFantom();
  await bas(actionButton(u, "Değerlendir"));
  expect(u.queryByTestId("fantom-tumorler")).not.toBeNull();
  expect(bildirim(u)).toBeNull();
  await bas(u.getByText("Paylaş / kopyala"));
  expect(bildirim(u)).toBe("Panoya kopyalandı.");
});

it("KRİTİK: araya giren güvenlik iletisi ne yeni analizle ne başarı iletisiyle kapanır", async () => {
  const u = await hataliFantom();
  act(() => { emitToast(GUVENLIK, "error"); });
  await bas(actionButton(u, "Değerlendir"));
  expect(u.queryByTestId("fantom-tumorler")).not.toBeNull();
  await bas(u.getByText("Paylaş / kopyala"));
  expect(bildirim(u)).toBe(GUVENLIK);
});

it("Hastalık: hatayı sunucu katmanı söylese de yeni değerlendirme başlayınca kalkar", async () => {
  const u = await ac("veterinarian", "Hastalık");
  for (const b of ["İştah Kaybı", "Kusma"]) await bas(u.getByText(b));
  analizYaniti = { durum: 500, veri: { detail: "Model yüklenemedi" } };
  await bas(actionButton(u, "Belirtileri değerlendir"));
  expect(bildirim(u)).toContain("Model yüklenemedi");
  analizYaniti = { durum: 200, veri: HASTALIK };
  await bas(actionButton(u, "Belirtileri değerlendir"));
  expect(u.queryAllByText(/Gastroenterit/)).not.toHaveLength(0);
  expect(bildirim(u)).toBeNull();
});
