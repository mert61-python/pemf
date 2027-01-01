// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz T3-14: sayfa «yaklaşık 5 saniye» isterken 1 saniyelik kayda uyarısız sonuç veriyordu. KURAL: kayıt 3 saniyeden kısaysa sonucun üstünde
 * yazar; sonuç ve istek aynı. Süre dosyadan okunur; okunamıyorsa (telefon) kaydın kendi süresi, yüklenen dosyada o da yoksa uyarı yok.
 */
let mockMode: "veterinarian" | "pet_owner" = "pet_owner";
let mockNo = 0;
const mockWave = jest.fn();
const mockPick = jest.fn();
const mockFetch = jest.fn(async (..._a: unknown[]) => ({ ok: true, status: 200, json: async () => ({ status: "success", top_1_class: "Fighting", top_1_prob: 0.9, top_k: [{ class: "Fighting", prob: 0.9 }], guvenilir: true }) }));
jest.mock("@/utils/waveform", () => ({ readWaveform: (...a: unknown[]) => mockWave(...a) }));
jest.mock("@/services/plainHttpGate", () => ({ ...jest.requireActual("@/services/plainHttpGate"), korunanFetch: (...a: unknown[]) => mockFetch(...a) }));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => ({ status: "success", id: 3 })) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com", operators: [] }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: `t314-${mockNo}`, name: "Duman", species: "Kedi" } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(async () => undefined), prepareToRecordAsync: jest.fn(async () => undefined), uri: "file:///miyav.m4a" }),
  RecordingPresets: { HIGH_QUALITY: {} }, setAudioModeAsync: jest.fn(async () => undefined), requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" } }));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: (...a: unknown[]) => mockPick(...a) }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "QUJD"), EncodingType: { Base64: "base64" } }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { AiHubScreen } from "@/screens/AiHubScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
let now = 0;
type U = ReturnType<typeof render>;
const press = async (u: U, text: string) => { now += 1000; await act(async () => { fireEvent.press(u.getByText(text)); }); await act(async () => {}); };
const open = async (mode: typeof mockMode) => {
  mockMode = mode;
  mockNo += 1;
  const u = render(<AiHubScreen />);
  await act(async () => {});
  now += 1000;
  await act(async () => { fireEvent.press(mode === "pet_owner" ? u.getByTestId("pet-ses-baslik") : u.getByLabelText(T("ai.modul.kediSesi.ad"))); });
  return u;
};
/** Sonucun üstündeki uyarı ve sonuç, ekrandaki sırayla. */
const order = (u: U) => u.root.findAll((n: { type: unknown; props: { testID?: string } }) => typeof n.type === "string" && ["ses-kayit-kisa", "ai-sonuc"].includes(String(n.props.testID))).map((n: { props: { testID: string } }) => n.props.testID);

beforeEach(() => {
  now = 1_800_000_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  mockFetch.mockClear();
  mockWave.mockReset().mockResolvedValue(null);
  mockPick.mockReset().mockResolvedValue({ canceled: false, assets: [{ uri: "file:///dosya.mp3", name: "dosya.mp3" }] });
});
afterEach(() => { jest.restoreAllMocks(); });

describe.each(["pet_owner", "veterinarian"] as const)("%s", (mode) => {
  it.each([["1 saniye", 1.04, "1"], ["2,9 saniye", 2.96, "2,9"]])("KRİTİK: %s süren dosyada uyarı sonucun üstünde, sonuç yerinde", async (_ad, seconds, shown) => {
    mockWave.mockResolvedValue({ peaks: [1], seconds });
    const u = await open(mode);
    await press(u, T("ai.ses.sesYukle"));
    expect(order(u)).toEqual([]); // sonuçtan önce yazmaz
    await press(u, mode === "pet_owner" ? T("ai.ses.sesiAnalizEt") : T("ai.fgs.analiziBaslat"));
    expect(order(u)).toEqual(["ses-kayit-kisa", "ai-sonuc"]);
    expect(u.getByText(`Kayıt kısa (${shown} sn). Daha güvenilir sonuç için yaklaşık 5 saniye kaydedin.`)).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it.each([["tam 3 saniye", { peaks: [1], seconds: 3 }], ["süresi okunamayan dosya", null]])("KARŞIT: %s → uyarı yok", async (_ad, wave) => {
    mockWave.mockResolvedValue(wave);
    const u = await open(mode);
    await press(u, T("ai.ses.sesYukle"));
    await press(u, mode === "pet_owner" ? T("ai.ses.sesiAnalizEt") : T("ai.fgs.analiziBaslat"));
    expect(order(u)).toEqual(["ai-sonuc"]);
  });

  it("KRİTİK (telefon): dalga çözülemezse kaydın kendi süresi; kısa kayıttan sonra yüklenen dosyaya taşınmaz", async () => {
    const u = await open(mode);
    await press(u, T("ai.ses.kaydet"));
    await press(u, T("ai.ses.durdur")); // 1 saniye sonra
    await press(u, mode === "pet_owner" ? T("ai.ses.sesiAnalizEt") : T("ai.fgs.analiziBaslat"));
    expect(order(u)).toEqual(["ses-kayit-kisa", "ai-sonuc"]);
    await press(u, T("ai.ses.sesYukle"));
    await press(u, mode === "pet_owner" ? T("ai.ses.sesiAnalizEt") : T("ai.fgs.analiziBaslat"));
    expect(order(u)).toEqual(["ai-sonuc"]);
  });
});
