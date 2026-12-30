// Author: mertaygn, cglrgrkn
/**
 * GK6 (B7, sahip kararı Y789) — fantom kalınlığı girilmemiş kabin karesinde üç odaklı fantom için "5 tümör odağı · Tümör tespiti: güvenilir"
 * yazıyordu; üç odak fantomun dışındaydı. SÖZLEŞME: kalınlık yokken "doğrulanmadı" + ne yapılacağı + "5 olası odak"; kalınlık girilip yeniden
 * bakılınca yazı yeniden hesaplanır. Dosyadan fotoğraf ve "güvenilir değil" yazısı eskisi gibi; odak listesi ve CSV hiç değişmez.
 */
const mockIndir = jest.fn(async (name: string, _metin: string) => ({ place: "shared", name }));
jest.mock("@/utils/resultExport", () => ({ ...jest.requireActual("@/utils/resultExport"), csvIndir: (a: string, m: string) => mockIndir(a, m) }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
  aiHataMesaji: jest.fn(() => "hata"),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "researcher", hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 7800;
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `B7-${mockHastaId}` } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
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
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async () => ({ uri: "file:///g-kucuk.jpg", base64: "G64" })) }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";
import { textOf } from "@/components/ui/__tests__/textOf";
import i18n from "@/i18n";
import { colors } from "@/theme/tokens";
import { rowLabels } from "./aiHubNavigation";

const YOL = "Fantom kalınlığı girilmedi — Kabin kalibrasyonu › Örnek ayarları ▸ bölümünden girin.";
const kapi = (nedenler: string[]) => ({
  surulebilir: nedenler.length === 0, pemf_gecerli: nedenler.length === 0, nedenler, eylem: "",
  mesajlar: nedenler.map((kod) => ({ kod, metin: kod === "fantom_ayari_yok" ? YOL : `Neden: ${kod}.` })), varsayimlar: [],
});
const fantom = (n: number, nedenler: string[], reliable = true) => ({
  status: "success", success: true, method: "coil_ring", mm_per_px: 0.31, n_tumor: n, image_base64: "OUT64", reliable, pemf_kapisi: kapi(nedenler),
  tumor_regions: Array.from({ length: n }, (_, i) => ({ tumor_id: `T${i + 1}`, centroid_cabin_mm: [10 * i, 0, 5], area_mm2: 300 + i })),
});
/** Kabin karesi, kalınlık girilmemiş (A16) · kalınlık girilmiş (A08) · dosyadan yakın çekim (konum kabinde değil, neden başka). */
const KABIN_EKSIK = fantom(5, ["pemf_gecersiz", "fantom_ayari_yok"]);
const KABIN_TAM = fantom(5, []);
const DOSYA = fantom(5, ["pemf_gecersiz", "kalibrasyon_kamera_farkli"]);

let mockYanit: unknown;
type Cizim = ReturnType<typeof render>;
async function ac(): Promise<Cizim> {
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText("Fantom Tümör")[0]);
  await act(async () => { fireEvent.press(await waitFor(() => u.getByText("Galeriden Seç"))); });
  return u;
}
async function analiz(u: Cizim, yanit: unknown) {
  mockYanit = yanit;
  const once = jest.mocked(global.fetch).mock.calls.length;
  await act(async () => { fireEvent.press(await waitFor(() => u.getByText("Değerlendir"))); });
  await waitFor(() => expect(jest.mocked(global.fetch).mock.calls.length).toBeGreaterThan(once));
  await waitFor(() => u.getByText("Değerlendir"));
}
const tespit = (u: Cizim) => textOf(u.getByTestId("pemf-kapisi-tespit"));
/** "Fantom kalınlığını girin" satırı kaç kez yazıyor. */
const eylem = (u: Cizim) => u.queryAllByTestId("pemf-kapisi-kalinlik-girin").length;
async function liste(u: Cizim) {
  mockIndir.mockClear();
  await act(async () => { await new Promise((r) => setTimeout(r, 450)); }); // düğme aynı basışın 400 ms içindeki tekrarını yutar
  await act(async () => { fireEvent.press(u.getByLabelText("CSV indir")); });
  return { satirlar: rowLabels(u, "fantom-tumorler"), csv: mockIndir.mock.calls };
}

beforeEach(() => {
  mockHastaId += 1;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => mockYanit })) as unknown as typeof fetch;
});
afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK GEÇ GELEN VERİ: kalınlık yokken '5 olası odak' + 'doğrulanmadı' + ne yapılacağı; kalınlık girilip yeniden bakılınca eskisi gibi. Liste ve CSV aynı", async () => {
  const u = await ac();
  await analiz(u, KABIN_EKSIK);
  expect(u.getByText("5 olası odak")).toBeTruthy();
  expect(u.queryByText("5 tümör odağı")).toBeNull();
  expect(tespit(u)).toBe("Tümör tespiti: doğrulanmadı");
  expect(StyleSheet.flatten(u.getByTestId("pemf-kapisi-tespit").props.style).color).toBe(colors.warn);
  expect(u.queryByText(/güvenilir/)).toBeNull();
  expect(textOf(u.getByTestId("pemf-kapisi-kalinlik-girin"))).toBe("Fantom kalınlığını girin: kalınlık bilinmeden fantomun dışındaki yerler de odak sayılabilir.");
  expect(textOf(u.getByTestId("pemf-kapisi-fantom_ayari_yok"))).toBe(YOL);
  const once = await liste(u);
  expect([once.satirlar.length, once.csv.length]).toEqual([5, 1]);

  await analiz(u, KABIN_TAM);
  await waitFor(() => expect(u.getByText("5 tümör odağı")).toBeTruthy());
  expect(u.queryByText("5 olası odak")).toBeNull();
  expect(tespit(u)).toBe("Tümör tespiti: güvenilir");
  expect(eylem(u)).toBe(0);
  expect(await liste(u)).toEqual(once);
});

it.each([[1, "1 olası odak", "1 possible focus"], [5, "5 olası odak", "5 possible foci"]])("EN: %s odak", async (n, tr, en) => {
  const u = await ac();
  await analiz(u, fantom(n, ["fantom_ayari_yok"]));
  expect(u.getByText(tr)).toBeTruthy();
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(u.getByText(en)).toBeTruthy();
  expect(tespit(u)).toBe("Tumor detection: not verified");
  expect(textOf(u.getByTestId("pemf-kapisi-kalinlik-girin"))).toBe("Enter the phantom thickness: until it is known, spots outside the phantom can also be counted as foci.");
});

it("KARŞIT: dosyadan fotoğrafta yazı eskisi gibi", async () => {
  const u = await ac();
  await analiz(u, DOSYA);
  expect(u.getByText("5 tümör odağı")).toBeTruthy();
  expect([tespit(u), eylem(u)]).toEqual(["Tümör tespiti: güvenilir", 0]);
});

it("KARŞIT: tespit güvenilmezse bugünkü 'güvenilir değil' yazar; kalınlık yokken başlık yine kesin konuşmaz", async () => {
  const u = await ac();
  await analiz(u, fantom(5, ["fantom_ayari_yok", "guvenilir_degil"], false));
  expect(u.getByText("5 olası odak")).toBeTruthy();
  expect([tespit(u), eylem(u)]).toEqual(["Tümör tespiti: güvenilir değil", 0]);
});

it("odak yoksa ve sunucu neden listesi göndermezse başlık eskisi gibi", async () => {
  const u = await ac();
  await analiz(u, fantom(0, ["fantom_ayari_yok"]));
  expect(u.getByText("Tümör odağı bulunamadı")).toBeTruthy();
  await analiz(u, { ...fantom(5, []), pemf_kapisi: { surulebilir: true, pemf_gecerli: true } });
  await waitFor(() => expect(u.getByText("5 tümör odağı")).toBeTruthy());
  await analiz(u, { ...fantom(4, []), pemf_kapisi: undefined });
  await waitFor(() => expect(u.getByText("4 tümör odağı")).toBeTruthy());
});
