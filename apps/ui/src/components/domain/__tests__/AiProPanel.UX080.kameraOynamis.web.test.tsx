// Author: mertaygn, cglrgrkn
/**
 * UX-080 (istem 136B G5b-3a, B1 AZ; mercek B) — arayüz kolu: "kamera oynamış" kilidinde ekran yeşil "Kabin işaretleri 8/9 · konum hazır",
 * "3B konum ölçülüyor", "tümör aranıyor…" diyordu; asıl neden yoktu (yöntem sabit düzlem değilken şerit nedene hiç girmiyordu).
 * SÖZLEŞME: kapı kodu `kamera_oynamis` iken şerit yöntemden BAĞIMSIZ neden + çözüm söyler ("Kamera yerinden oynamış — … «İşaretleri
 * denetle ve sürdür»"); kalibrasyon kartına `kameraOynamis` geçer (katlı durum satırı yeşil "konum hazır" DEMEZ). GEÇ GELEN VERİ: kod
 * sonradan gelir / kalkar → şerit ve kart her poll'da yeniden. Konumlandıysa "konumlandı" AYNEN. Kapı (sürmez) AYNEN.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
const mockPost = jest.fn(async (_yol: string, _g?: unknown): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
let mockVision: Record<string, unknown> | undefined;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
const mockKartProps: Record<string, unknown>[] = [];
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => ({
  KabinKalibrasyonuKarti: (p: Record<string, unknown>) => { mockKartProps.push(p); return null; },
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel, asamaMetniArastirma } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockVision = undefined;
  mockKartProps.length = 0;
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 3000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
async function hazirlikta() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  return u;
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());



const KOD = { active: false, localized: false, hazirlikActive: true, model: "petri", kapiEylem: "Kamera oynamış olabilir — …", kapiEylemKodu: "kamera_oynamis" };
async function petriHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  return u;
}
const sonKart = () => mockKartProps[mockKartProps.length - 1] ?? {};

it("KRİTİK UX-080 GEÇ GELEN VERİ: kilit kodu sonradan gelir → şeritte NEDEN + çözüm (yöntem yokken de), karta kameraOynamis; kalkınca geri", async () => {
  const u = await petriHazirlik();
  expect(metin(u)).not.toContain("Kamera yerinden oynamış");
  expect(sonKart().kameraOynamis).toBe(false);
  mockDurum = { ...KOD };
  await ilerle(3000);
  expect(metin(u)).toContain("Kamera yerinden oynamış — kuyu konumu doğrulanamıyor, bobin sürülmez.");
  expect(metin(u)).not.toContain("aranıyor…");
  expect(sonKart().kameraOynamis).toBe(true);
  expect(u.queryByTestId("aipro-isaret-denetle")).not.toBeNull();
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  expect(metin(u)).not.toContain("Kamera yerinden oynamış");
  expect(sonKart().kameraOynamis).toBe(false);
});

it("UX-080 saf işlev: kod kamera_oynamis → neden (yöntemden bağımsız); konumlandıysa 'konumlandı'; başka kod AYNEN", () => {
  const ortak = { ozne: "petri plakası", ozneIpucu: "", hedefEtiketi: "Kuyu", hedefEtiketiKucuk: "kuyu", ozneVar: true, hedefSayisi: 0, guvenYuzde: 90, gecikmeIpucu: "" };
  expect(asamaMetniArastirma({ ...ortak, localized: false, yontem: "", kapiEylemKodu: "kamera_oynamis" })).toMatch(/^⚠️ Kamera yerinden oynamış/);
  expect(asamaMetniArastirma({ ...ortak, localized: true, yontem: "sabit_duzlem", kapiEylemKodu: "kamera_oynamis" })).not.toMatch(/oynamış/);
  expect(asamaMetniArastirma({ ...ortak, localized: false, yontem: "", kapiEylemKodu: "kor_bolge_on" })).not.toMatch(/oynamış/);
});
