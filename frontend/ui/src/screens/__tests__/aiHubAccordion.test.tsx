// Author: mertaygn, cglrgrkn
/**
 * AI HUB: MODÜLLER ARASINDA GİDİP GELİRKEN SONUÇ KAYBOLMAZ (saha bildirimi 2026-08-12).
 *
 * ARIZA: ikinci bir modüle dokunulunca BİRİNCİNİN gövdesi kapanıyor, sonucu görünmez oluyordu.
 * NEDEN ÖNEMLİ: akış karşılaştırmalı — hekim yüz ağrısı puanıyla ses analizine birlikte bakıyor.
 *
 * Onaylı tasarımda (s. 41 / 111) aynı anda TEK modül açıktır; aynı bulgunun yeni düzendeki sözleşmesi: açılan modül öncekinin sonucunu
 * SİLMEZ; ona dönmek geniş ekranda tek dokunuştur (sekmeler hep görünür), telefonda geri + satır; dönünce sonuç ve fotoğraf yerindedir,
 * yeni istek gitmez. "Hepsi hep açık" ya da "sonuç kapanınca silinir" kırmızıdır.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
// ⚠️ `hasAiHub` ŞART: ekran onu okur ve YOKSA ev-sahibi ekranına düşer (modül ızgarası hiç
// render edilmez). İlk denemede eksikti ve test "etiket bulunamadı" diye düşüyordu.
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", hasAiHub: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ research: true }) }));
let mockHastaNo = 0; // her sınavda yeni hasta → modül belleği boş başlar
// Hasta seçili olmalı: `patientName` modül gövdelerine geçer.
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), selectedPatient: { id: mockHastaNo, name: "Test Hasta" } }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionFresh: false }),
}));
// Hasta kapısı: testte hasta seçimi akışı konumuz değil → çocukları doğrudan render et.
jest.mock("@/components/domain/PatientGate", () => {
  const React = require("react");
  return { PatientGate: ({ children }: any) => React.createElement(React.Fragment, null, children) };
});
let mockGenis = false;
jest.mock("@/hooks/useResponsive", () => {
  const gercek = jest.requireActual("@/hooks/useResponsive");
  return { ...gercek, useResponsive: () => ({ ...gercek.useResponsive(), ...(mockGenis ? { isCompact: false, width: 1440, height: 900, shellKind: "sidebar" } : {}) }) };
});
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///kedi.jpg" }] })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true })),
}));
jest.mock("expo-image-manipulator", () => ({ SaveFormat: { JPEG: "jpeg" }, manipulateAsync: jest.fn(async (uri: string) => ({ uri, base64: "QUJD" })) }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ name: "miyav.wav", uri: "file:///miyav.wav" }] })) }));
// Kamera / ses donanımı sahte; modüller, bellekleri ve gezinme gerçek.
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));
jest.mock("expo-audio", () => ({
  useAudioRecorder: () => ({ record: jest.fn(), stop: jest.fn(), uri: null }),
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";

import { AiHubScreen } from "@/screens/AiHubScreen"; // named export (PemfApp da böyle alıyor)
import { actionButton, closeModule, isModuleOpen, scoreLabel } from "./aiHubNavigation";

type U = ReturnType<typeof render>;
const YUZ = "Yüz Ağrısı (FGS)";
const SES = "Kedi Sesi";
const TUMU = [YUZ, "Hastalık", "Termal", "Retikülosit", SES, "Kedi Organ"];
const cevaplar: Record<string, unknown> = {
  "/ai/vision/landmark": { status: "success", detected: true, fgs_total: 4, image_base64: "QUJD" },
  "/ai/sound/cat": { status: "success", top_1_class: "Happy", top_1_prob: 0.7, top_k: [{ class: "Happy", prob: 0.7 }] },
};
let fetchMock: jest.Mock;

beforeEach(() => {
  mockHastaNo += 1;
  mockGenis = false;
  fetchMock = jest.fn(async (url: string) => ({ ok: true, status: 200, json: async () => cevaplar[String(url).replace(/^.*\/api/, "")] ?? null }));
  (global as any).fetch = fetchMock;
});

const ac = (u: U, ad: string) => fireEvent.press(u.getAllByLabelText(ad)[0]);
async function degerlendir(u: U, sec: string) {
  await act(async () => { fireEvent.press(u.getByRole("button", { name: sec })); });
  await act(async () => { fireEvent.press(actionButton(u, "Değerlendir")); });
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); });
}
const agriSonucu = (u: U) => [u.queryAllByText("Orta derece ağrı").length, scoreLabel(u)];
const sesSonucu = (u: U) => u.queryAllByText("Mutlu ve Keyifli").length;

describe("AI Hub: tek modül açık, sonuçlar yerinde", () => {
  it("KRİTİK telefon: ikinci modülde değerlendirme birincinin sonucunu SİLMEZ; geri dönünce sonuç yeni istek olmadan yerinde", async () => {
    const u = render(<AiHubScreen />);
    ac(u, YUZ);
    await degerlendir(u, "Galeriden Seç");
    expect(agriSonucu(u)).toEqual([1, "FGS Skoru: 4 / 10"]);
    closeModule(u);
    ac(u, SES);
    expect([isModuleOpen(u, YUZ), isModuleOpen(u, SES)]).toEqual([false, true]); // aynı anda TEK modül
    expect(agriSonucu(u)).toEqual([0, null]);
    await degerlendir(u, "Ses Yükle");
    expect(sesSonucu(u)).toBe(1);
    const istek = fetchMock.mock.calls.length;
    closeModule(u);
    ac(u, YUZ);
    expect(agriSonucu(u)).toEqual([1, "FGS Skoru: 4 / 10"]);
    closeModule(u);
    ac(u, SES);
    expect(sesSonucu(u)).toBe(1);
    expect(fetchMock.mock.calls.length).toBe(istek);
  });

  it("KRİTİK geniş ekran: öteki modül TEK dokunuş uzakta (sekmeler hep görünür); gidip gelince iki sonuç da yerinde", async () => {
    mockGenis = true;
    const u = render(<AiHubScreen />);
    ac(u, YUZ);
    const sekmeler = () => u.getAllByRole("tab").map((n) => [n.props.accessibilityLabel, !!n.props.accessibilityState?.selected]);
    const yalniz = (ad: string) => TUMU.map((x) => [x, x === ad]);
    expect(sekmeler()).toEqual(expect.arrayContaining(yalniz(YUZ)));
    await degerlendir(u, "Galeriden Seç");
    ac(u, SES);
    expect(sekmeler()).toEqual(expect.arrayContaining(yalniz(SES)));
    expect(agriSonucu(u)).toEqual([0, null]);
    await degerlendir(u, "Ses Yükle");
    const istek = fetchMock.mock.calls.length;
    ac(u, YUZ);
    expect(agriSonucu(u)).toEqual([1, "FGS Skoru: 4 / 10"]);
    ac(u, SES);
    expect(sesSonucu(u)).toBe(1);
    expect(fetchMock.mock.calls.length).toBe(istek);
  });

  it("KRİTİK geniş ekran (2.4.5 #31): açık sekmeye yeniden basmak modülü KAPATMAZ; fotoğraf ve sonuç yerinde kalır", async () => {
    mockGenis = true;
    const u = render(<AiHubScreen />);
    ac(u, YUZ);
    await degerlendir(u, "Galeriden Seç");
    const istek = fetchMock.mock.calls.length;
    fireEvent.press(u.getByRole("tab", { name: YUZ }));
    expect(isModuleOpen(u, YUZ)).toBe(true);
    expect(u.queryAllByText("Ne değerlendirelim?")).toHaveLength(0);
    expect(agriSonucu(u)).toEqual([1, "FGS Skoru: 4 / 10"]);
    expect(fetchMock.mock.calls.length).toBe(istek);
  });

  it("geniş ekranda listeye «Tüm analizler» döndürür; öteki modüller etkilenmez", () => {
    mockGenis = true;
    const u = render(<AiHubScreen />);
    ac(u, YUZ);
    expect(u.queryAllByText("Ne değerlendirelim?")).toHaveLength(0);
    fireEvent.press(u.getByRole("button", { name: "Tüm analizler" }));
    expect(u.getByText("Ne değerlendirelim?")).toBeTruthy();
    expect(u.queryAllByRole("tab")).toHaveLength(0);
    for (const ad of TUMU) expect(u.getAllByRole("button", { name: ad })).toHaveLength(1);
  });
});
