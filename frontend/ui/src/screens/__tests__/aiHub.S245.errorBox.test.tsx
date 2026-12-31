// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #20 / #23 / #4 — analiz ekranında ret bir kez ve görünen yerde söylenir.
 *  - #20: karanlık fotoğrafın iletisi hem bildirimde hem modülün kutusunda duruyordu → yalnız kutu; sunucunun sözü AYNEN, ekran okuyucuya kutu
 *    okunur, "Ne yapmalı" eklenmez (ileti yapılacağı söylüyor).
 *  - #23: ev sahibinde «Yeni Fotoğraf» eski fotoğrafın hata kutusunu bırakıyordu → sıradaki fotoğraf da bozukmuş gibi okunuyordu.
 *  - #4: kamera / mikrofon izni kutusu görünen parçanın dışında açılıyordu → sayfa kutuya kayar; kutu açıkken yeniden basınca yine kayar.
 */
let mockMode = "veterinarian";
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
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, hasAiHub: mockMode !== "pet_owner" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaId = 24500;
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaId, name: `Kedi-${mockHastaId}` } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }) }));
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
const mockIzin = jest.fn(async () => ({ granted: true }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null, prepareToRecordAsync: jest.fn() }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: () => mockIzin(),
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///foto.jpg" }] })),
  MediaTypeOptions: { Images: "Images" },
}));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(async () => ({ uri: "file:///kucuk.jpg", base64: "KUCUK64" })), SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: true })) }));
jest.mock("expo-file-system/legacy", () => ({ readAsStringAsync: jest.fn(async () => "U0VT"), documentDirectory: "file:///" }));

import React from "react";
import { Image } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import i18n from "i18next";

import { PAGE_START, ScrollToProvider } from "@/context/ScrollToContext";
import { AiHubScreen } from "@/screens/AiHubScreen";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
/** Sunucunun sözü (SOZLESME.md: 422 `goruntu_karanlik`). */
const KARANLIK = "Fotoğraf çok karanlık — ışığı açıp yeniden çekin.";
const mockKaydir = jest.fn();
const ciz = () => render(<ScrollToProvider value={mockKaydir}><AiHubScreen /></ScrollToProvider>);
type U = ReturnType<typeof ciz>;
/** Modülü açar. Açılınca sayfa bir kez başa gelir (`aiHub.S245.moduleOpensAtTop`); testler ondan SONRAKİ kaymaları sayar. */
const openModule = (u: U, key: string) => {
  fireEvent.press(u.getAllByLabelText(T(key))[0]);
  expect(mockKaydir.mock.calls.splice(0)).toEqual([[PAGE_START]]);
};
const kutu = (u: U) => u.queryByTestId("analiz-hata-kutusu");
const yanit = (durum: number, govde: object) => (global.fetch as jest.Mock).mockResolvedValueOnce({
  ok: durum === 200, status: durum, headers: { get: (ad: string) => (ad === "X-PEMF-Neden" && durum === 422 ? "goruntu_karanlik" : null) }, json: async () => govde });
const bas = async (u: U, ad: string) => { await act(async () => { fireEvent.press(u.getAllByText(ad).at(-1)!); }); };

beforeEach(() => {
  mockHastaId += 1;
  mockMode = "veterinarian";
  mockToast.mockClear();
  mockKaydir.mockClear();
  mockIzin.mockResolvedValue({ granted: true });
  global.fetch = jest.fn();
  jest.spyOn(Image, "getSize").mockImplementation(((_u: string, ok: (w: number, h: number) => void) => { ok(800, 600); }) as any);
});
afterEach(() => { jest.restoreAllMocks(); });

describe("#20 karanlık fotoğraf: tek ve doğru ileti", () => {
  it.each([
    ["veterinarian", "ai.modul.termal.ad"],
    ["veterinarian", "ai.modul.yuzAgrisi.ad"],
    ["researcher", "ai.modul.petriKuyu.ad"],
    ["researcher", "ai.modul.bobrekCt.ad"],
  ])("KRİTİK %s · %s: sunucunun sözü ekranda BİR KEZ, bildirim yok; kutu okunur ve görünen yere gelir", async (kip, modul) => {
    mockMode = kip;
    yanit(422, { detail: KARANLIK });
    const u = ciz();
    openModule(u, modul);
    await bas(u, "Galeriden Seç");
    await bas(u, "Değerlendir");
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    expect(u.getAllByText(KARANLIK)).toHaveLength(1);
    expect(u.getByText(KARANLIK).props.accessibilityRole).toBe("alert");
    expect(mockToast.mock.calls.filter((c) => c[1] === "error")).toEqual([]);
    expect(u.queryByText(/^Ne yapmalı:/)).toBeNull();
    expect(mockKaydir).toHaveBeenCalledTimes(1);
    expect(mockKaydir.mock.calls[0][1]).toEqual({ ifHidden: true });
    expect(mockKaydir.mock.calls[0][0].props.testID).toBe("analiz-hata-kutusu");
  });

  it("KRİTİK ev sahibi: karanlık fotoğraf 'renkli fotoğraf çekin' ya da uzman diliyle değil, kendi nedeniyle söylenir; bildirim yok", async () => {
    mockMode = "pet_owner";
    yanit(422, { detail: KARANLIK });
    const u = ciz();
    await bas(u, "Galeriden Seç");
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    expect(u.getAllByText(KARANLIK)).toHaveLength(1);
    expect(u.queryByText(T("ai.hayvanSahibi.renkliFotograf"))).toBeNull();
    expect(mockToast.mock.calls.filter((c) => c[1] === "error")).toEqual([]);
  });

  it("aynı hata yeniden gelirse sayfa yine kutuya kayar (her deneme kendi yanıtını gösterir)", async () => {
    yanit(422, { detail: KARANLIK });
    yanit(422, { detail: KARANLIK });
    const u = ciz();
    openModule(u, "ai.modul.termal.ad");
    await bas(u, "Galeriden Seç");
    await bas(u, "Değerlendir");
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    await bas(u, "Tekrar dene");
    await waitFor(() => expect(mockKaydir).toHaveBeenCalledTimes(2));
    expect(u.getAllByText(KARANLIK)).toHaveLength(1);
  });
});

describe("#23 «Yeni Fotoğraf» eski hatayı temizler", () => {
  it("KRİTİK: hata kutusu fotoğrafla birlikte kalkar; seçim ekranına dönülünce ve yeni fotoğraf iyi sonuç verince geri gelmez", async () => {
    mockMode = "pet_owner";
    yanit(422, { detail: KARANLIK });
    const u = ciz();
    await bas(u, "Galeriden Seç");
    await waitFor(() => expect(kutu(u)).not.toBeNull());
    await bas(u, T("ai.hayvanSahibi.yeniFotograf"));
    expect(kutu(u)).toBeNull();
    expect(u.queryByText(KARANLIK)).toBeNull();
    expect(u.getByTestId("pet-secim")).toBeTruthy();
    yanit(200, { status: "success", detected: true, fgs_score: 1, fgs_band: "yok", confidence: 0.9 });
    await bas(u, "Galeriden Seç");
    await waitFor(() => expect(u.queryByTestId("ai-sonuc")).not.toBeNull());
    expect(kutu(u)).toBeNull();
  });
});

describe("#4 izin kutusu görünen yerde açılır", () => {
  it("KRİTİK: ret gelince sayfa izin kutusuna kayar; kutu açıkken yeniden basınca YİNE kayar", async () => {
    mockIzin.mockResolvedValue({ granted: false });
    const u = ciz();
    openModule(u, "ai.modul.kediSesi.ad");
    await act(async () => { fireEvent.press(u.getByText(T("ai.ses.kaydet"))); });
    await waitFor(() => expect(u.queryByTestId("izin-kutusu")).not.toBeNull());
    expect(mockKaydir).toHaveBeenCalledTimes(1);
    expect(mockKaydir.mock.calls[0][1]).toEqual({ ifHidden: true });
    expect(mockKaydir.mock.calls[0][0].props.testID).toBe("izin-kutusu");
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); }); // düğmenin çift basış koruması
    await act(async () => { fireEvent.press(u.getByText(T("ai.ses.kaydet"))); });
    await waitFor(() => expect(mockKaydir).toHaveBeenCalledTimes(2));
    expect(u.queryAllByTestId("izin-kutusu")).toHaveLength(1);
  });
});
