// Author: mertaygn, cglrgrkn
/**
 * UX-045 (istem 136B G5b-3a, B1 AZ; mercek B): petri hazırlığında aynı anda rozette "konum ölçülüyor — ilk ölçüm bekleniyor" ve şeritte
 * "Kuyu konumu doğrulanamadı — görüntü çok parlak (patlama / yansıma)…" (çelişki). SÖZLEŞME: kapı nedeni (kalite / yerleşim) şeritteyken ve
 * konum yokken rozet ÇİZİLMEZ — tek durum şeritte; yanında [Tekrar dene] (konumu hemen yeniden ölçer: /ai/pro/calibrate). GEÇ GELEN VERİ:
 * neden sonradan gelir / kalkar → rozet ve düğme her poll'da yeniden hesaplanır. Kapı değişmez (kalite kalan kare yine lokalize edilmez).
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
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => ({ KabinKalibrasyonuKarti: () => null }));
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


const PARLAK = "Görüntü çok parlak (patlama / yansıma) — oda ışığını azaltın ya da kabin ışığını kısın.";
async function petriHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0, method: "sabit_duzlem" };
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  return u;
}

it("KRİTİK UX-045: kapı nedeni (görüntü çok parlak) şeritteyken rozet YOK — tek durum + [Tekrar dene]", async () => {
  const u = await petriHazirlik();
  expect(u.queryByTestId("kalibrasyon-rozeti-duzlem-bekliyor")).not.toBeNull(); // nedensiz: rozet var
  expect(u.queryByTestId("aipro-kapi-tekrar-dene")).toBeNull();
  mockDurum = { ...mockDurum, kapiUyari: PARLAK };
  await ilerle(3000);
  expect(u.queryByTestId("kalibrasyon-rozeti-duzlem-bekliyor")).toBeNull();
  expect(metin(u)).toContain("Görüntü çok parlak (patlama / yansıma)");
  const dugme = u.queryByTestId("aipro-kapi-tekrar-dene");
  expect(dugme).not.toBeNull();
  const once = mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/calibrate").length;
  await act(async () => { fireEvent.press(dugme!); });
  expect(mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/calibrate").length).toBe(once + 1);
});

it("UX-045 GEÇ GELEN VERİ: neden kalkınca rozet geri gelir, düğme gider", async () => {
  const u = await petriHazirlik();
  mockDurum = { ...mockDurum, kapiUyari: PARLAK };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-kapi-tekrar-dene")).not.toBeNull();
  mockDurum = { ...mockDurum, kapiUyari: "" };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-kapi-tekrar-dene")).toBeNull();
  expect(u.queryByTestId("kalibrasyon-rozeti-duzlem-bekliyor")).not.toBeNull();
});

it("KARŞIT UX-045: konum bulunmuşsa (detected) eski neden rozeti / düğmeyi etkilemez", async () => {
  const u = await petriHazirlik();
  mockVision = { imageBase64: "QUJD", detected: true, reliability: 0.9, method: "sabit_duzlem", target: { x: 1, y: 2, z: 3 } };
  mockDurum = { ...mockDurum, kapiUyari: PARLAK, localized: true };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-kapi-tekrar-dene")).toBeNull();
});
