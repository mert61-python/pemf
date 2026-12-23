// Author: mertaygn, cglrgrkn
/**
 * INC-B-28 (1) (R4 artımlı R4a-8 X-2 — R4a-6 X-2 doğrulayıcı eki, Y665 — DÜŞÜK; INC-B-18 kolu). ÖLÇÜLEN (yayin a1a74916): kapı nedeni
 * `kalibrasyon_kamera_farkli` (seçili kamera kalibrasyonun kamerası değil) iken şerit "kalibrasyon yapılan kabin kamerasını seçin" diyor, ama
 * yanlış kamera bağlı ve kare verdiği için INC-B-18'in üç tetiği (kare yok · koptu · hazırlık kamera hatası) çalışmıyor → AI Pro'daki kabin
 * kamerası kartı (UX-088 özet) GİZLİ kalıyordu; kamera seçimi başka yerde yalnız kurulum sihirbazının 1. adımında.
 * SÖZLEŞME: kapı eylem kodu `kalibrasyon_kamera_farkli` iken karta `sorun` gider (kart görünür, «Kameraları tara» / seçim); KARŞIT: başka kapı
 * nedeni (kamera_oynamis) kamera kartını AÇMAZ.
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
let mockWs = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: mockWs, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
let mockKalYok = false;
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => {
  const React3 = require("react");
  return {
    KabinKalibrasyonuKarti: ({ onKalibrasyonYok }: { onKalibrasyonYok?: (y: boolean) => void }) => {
      React3.useEffect(() => { onKalibrasyonYok?.(mockKalYok); });
      return null;
    },
  };
});
jest.mock("@/components/domain/KabinKamerasiKarti", () => {
  const { Text } = require("react-native");
  return { KabinKamerasiKarti: ({ sorun }: { sorun?: boolean }) => <Text testID="kamera-karti-sorun">{String(!!sorun)}</Text> };
});
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockVision = undefined;
  mockWs = true;
  mockKalYok = false;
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


async function fantomHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  return u;
}

const sorun = (u: ReturnType<typeof render>) => u.getByTestId("kamera-karti-sorun").props.children;

it("KRİTİK INC-B-28 (1): kapı 'kalibrasyon_kamera_farkli' derken (kamera kare veriyor) kabin kamerası kartına SORUN gider — kart görünür", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
  mockDurum = {
    active: false, localized: false, hazirlikActive: true, model: "fantom", method: "sabit_duzlem",
    kapiEylem: "Seçili kamera kabin kalibrasyonunun kamerası değil — kalibrasyon yapılan kabin kamerasını seçin.",
    kapiEylemKodu: "kalibrasyon_kamera_farkli",
  };
  mockVision = { imageBase64: "QkJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("true");
});

it("KARŞIT INC-B-28 (1): başka kapı nedeni (kamera_oynamis) kamera kartını AÇMAZ", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom", method: "sabit_duzlem", kapiEylem: "Kamera oynamış olabilir", kapiEylemKodu: "kamera_oynamis" };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
});
