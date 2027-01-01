// Author: mertaygn, cglrgrkn
/**
 * UX-044 (istem 136B G5-AI): petri sonucunda iki büyük "VARSAYIM" uyarısı (A1 köşesi, kontrol kuyusu yok) varken başlık KESİN
 * "24 kuyu · 0 kanser, 24 sağlıklı" diyordu. SONRA: kanser eşikleri kontrol kuyusuyla doğrulanmadıysa (`varsayimlar` içinde
 * `kanser_esikleri`) başlık bunu SÖYLER — "24 kuyu · kanser bulgusu yok (kontrol kuyusu olmadan — doğrulanmamış)", kanser varsa
 * "olası kanser"; ton yeşil DEĞİL (bilgi). KARŞIT: kontrol kuyusu varsa (varsayım yok) başlık AYNEN.
 */
let mockMode = "researcher";
const mockToast = jest.fn();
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
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: true }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "r@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "r@x.com" }), useOperatorOptional: () => ({ operatorEmail: "r@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 900;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `V2V3-${mockHastaId}` } }),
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
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { AiHubScreen as Ekran } from "@/screens/AiHubScreen";

const kuyu = (id: string, label: string) => ({ well_id: id, label, organ_id: label === "cancer" ? 1 : 0, centroid_cabin_mm: [1, 2, 3], area_mm2: 150 });
const PETRI = (kuyular: any[], varsayimlar: string[]) => ({
  status: "success", success: true, method: "plate_grid", mm_per_px: 0.118, n_wells: kuyular.length,
  n_cancer: kuyular.filter((k) => k.label === "cancer").length, n_healthy: kuyular.filter((k) => k.label !== "cancer").length,
  wells: kuyular, image_base64: "OUT64", plausibility: { kip: "plaka" },
  pemf_kapisi: { surulebilir: false, pemf_gecerli: false, nedenler: [], eylem: "", mesajlar: [],
    varsayimlar: varsayimlar.map((kod) => ({ kod, metin: `VARSAYIM: ${kod} (test)` })) },
});
const BUTUN = (n: number, kanser = 0) => Array.from({ length: n }, (_, i) => kuyu(`K${i + 1}`, i < kanser ? "cancer" : "healthy"));

let mockYanit: any = null;
beforeEach(() => {
  mockHastaId += 1;
  mockMode = "researcher";
  mockToast.mockClear();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => mockYanit })) as any;
});

async function analiz(etiket: string, dugme: string, yanit: any, bekle: RegExp) {
  mockYanit = yanit;
  const u = render(<Ekran />);
  fireEvent.press(u.getAllByLabelText(etiket)[0]);
  await act(async () => { fireEvent.press(u.getAllByText("Galeriden Seç")[0]); });
  await act(async () => { fireEvent.press(u.getByText(dugme)); });
  await waitFor(() => expect(u.queryAllByText(bekle).length).toBeGreaterThan(0));
  return u;
}

describe("UX-044 · petri başlığı varsayımı söyler", () => {
  it("kontrol kuyusu yok + kanser yok → 'kanser bulgusu yok (kontrol kuyusu olmadan — doğrulanmamış)'; kesin başlık YOK", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI(BUTUN(24), ["a1_kosesi", "kanser_esikleri"]), /24 kuyu/);
    expect(u.queryAllByText(/24 kuyu · kanser bulgusu yok \(kontrol kuyusu olmadan — doğrulanmamış\)$/)).toHaveLength(1);
    expect(u.queryAllByText(/0 kanser, 24 sağlıklı/)).toHaveLength(0);
    expect(u.queryAllByText(/hepsi sağlıklı/)).toHaveLength(0);
  });

  it("kontrol kuyusu yok + 2 kanser → '2 olası kanser, 22 sağlıklı (… doğrulanmamış)'", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI(BUTUN(24, 2), ["kanser_esikleri"]), /24 kuyu/);
    expect(u.queryAllByText(/24 kuyu · 2 olası kanser, 22 sağlıklı \(kontrol kuyusu olmadan — doğrulanmamış\)$/)).toHaveLength(1);
  });

  it("KARŞIT: kontrol kuyusu var (yalnız A1 varsayımı) → başlık AYNEN kesin", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI(BUTUN(24, 1), ["a1_kosesi"]), /24 kuyu/);
    expect(u.queryAllByText(/24 kuyu · 1 kanser, 23 sağlıklı$/)).toHaveLength(1);
    expect(u.queryAllByText(/doğrulanmamış/)).toHaveLength(0);
  });

  it("KARŞIT: kontrol kuyusu var + kanser yok → başlık kesin: 'hepsi sağlıklı'", async () => {
    const u = await analiz("Petri Kuyu", "Değerlendir", PETRI(BUTUN(4), ["a1_kosesi"]), /4 kuyu/);
    expect(u.queryAllByText("4 kuyu, hepsi sağlıklı")).toHaveLength(1);
    expect(u.queryAllByText(/doğrulanmamış/)).toHaveLength(0);
  });

  it.each(["few_candidates", "ecc_failed", "plate_cropped"])("KRİTİK (göz P3-2, P3-3, GA-4): ızgara doğrulanmadıysa ya da plaka kadrajdan taşıyorsa (%s) kanser sonucu da güvenilmez; «kanser bulgusu yok» denmez", async (neden) => {
    const y: any = PETRI(BUTUN(24), ["kanser_esikleri"]);
    y.pemf_kapisi.nedenler = [neden];
    const u = await analiz("Petri Kuyu", "Değerlendir", y, /24 kuyu/);
    expect(u.queryAllByText("24 kuyu · ızgara doğrulanmadı, kanser sonucuna güvenmeyin")).toHaveLength(1);
    expect(u.queryAllByText(/yanlış yerden okunmuş olabilir/)).toHaveLength(1);
    expect(u.queryAllByText(/kanser bulgusu yok|hepsi sağlıklı|Hiçbir kuyu kanserli/)).toHaveLength(0);
  });

  it("KARŞIT: başka neden (kamera kalibrasyondakinden farklı) yalnız sürüşü ilgilendirir; cümle «sınıflandırılmadı» diye bitmez, ne bulunduğunu söyler", async () => {
    const y: any = PETRI(BUTUN(4), []);
    y.pemf_kapisi.nedenler = ["kalibrasyon_kamera_farkli"];
    const u = await analiz("Petri Kuyu", "Değerlendir", y, /4 kuyu/);
    expect(u.queryAllByText("4 kuyu, hepsi sağlıklı")).toHaveLength(1);
    expect(u.queryAllByText("Hiçbir kuyu kanserli olarak sınıflandırılmadı.")).toHaveLength(1);
  });

  it("varsayım listesi hiç yoksa (eski sunucu) → başlık AYNEN", async () => {
    const y: any = PETRI(BUTUN(3), []);
    delete y.pemf_kapisi.varsayimlar;
    const u = await analiz("Petri Kuyu", "Değerlendir", y, /3 kuyu/);
    expect(u.queryAllByText("3 kuyu, hepsi sağlıklı")).toHaveLength(1);
    expect(u.queryAllByText(/doğrulanmamış/)).toHaveLength(0);
  });
});
