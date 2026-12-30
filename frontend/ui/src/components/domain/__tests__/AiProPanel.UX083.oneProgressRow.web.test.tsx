// Author: mertaygn, cglrgrkn
/**
 * UX-083 (istem 136B G5b-3a, B1 AZ; mercek B): hazırlığın 2. saniyesinde 3 ileti — kamera kutusunda "Sunucu kamerası açılıyor…", rozette
 * "3B konum ölçülüyor — kamera açık, ilk ölçüm bekleniyor", şeritte "Fantomu tepsinin ortasına düz yerleştirin" (fantom yerindeyken).
 * SÖZLEŞME: şeritte TEK ilerleyen satır "◌/✓ kamera · ◌/✓ kabin konumu · ◌/✓ <özne>" (konumlanana dek, yalnız araştırma); rozet konum
 * yöntemi gelmeden çizilmez; yerleştirme ipucu yalnız özne 10 sn'de bulunamadıysa. GEÇ GELEN VERİ: kare / yöntem / özne sonradan gelince
 * satır yeniden çizilir (S-242.5). KARŞIT: kedi şeridi AYNEN. Y556: tık / kaydırma değişmedi, eşzamanlı ileti 3 → 1.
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
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));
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


async function fantomHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  return u;
}
const DURUMLAR = ["done", "pending", "blocked"];
/** Hazırlık satırlarının durumu, sırayla: kamera · konum · örnek (satır yoksa "yok"). */
const satirlar = (u: ReturnType<typeof render>) =>
  ["kamera", "konum", "ozne"].map((ad) => DURUMLAR.filter((d) => u.queryByTestId(`aipro-hazirlik-ilerleme-${ad}-${d}`)).join("+") || "yok").join(" ");

it("KRİTİK UX-083: hazırlık başında TEK ilerleyen liste; 'konum ölçülüyor' rozeti ve yerleştirme ipucu YOK", async () => {
  const u = await fantomHazirlik();
  expect(u.queryAllByTestId("aipro-hazirlik-ilerleme")).toHaveLength(1);
  expect(satirlar(u)).toBe("pending pending pending");
  expect(u.getByText("Fantom aranıyor")).toBeTruthy();
  expect(metin(u)).not.toContain("3B konum ölçülüyor");
  expect(metin(u)).not.toContain("Fantomu tepsinin ortasına");
});

it("UX-083: özne 10 sn'de bulunamazsa yerleştirme ipucu GELİR (önce değil)", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 }; // kamera kare veriyor (UX-046 kolu ayrı)
  await ilerle(3000);
  expect(metin(u)).not.toContain("Fantomu tepsinin ortasına");
  await ilerle(6000);
  expect(metin(u)).toContain("Fantomu tepsinin ortasına düz yerleştirin");
});

it("KRİTİK UX-083 GEÇ GELEN VERİ: kare, konum yöntemi ve özne SONRADAN gelir → satırlar her adımda yeniden çizilir; rozet yöntemle gelir", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(satirlar(u)).toBe("done pending pending");
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0, method: "sabit_duzlem" };
  mockDurum = { ...mockDurum, subjectDetected: true };
  await ilerle(3000);
  expect(satirlar(u)).toBe("done done done");
  expect(u.getByText("Fantom görünüyor")).toBeTruthy();
  expect(metin(u)).not.toContain("3B konum ölçülüyor");
});

it("KRİTİK DA-12 (INC-M-3 (3)) GEÇ GELEN VERİ: plaka görünse de ızgarası doğrulanmadıysa 'Petri plakası görünüyor' DENMEZ; doğrulanınca gelir", async () => {
  const u = await hazirlikta();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { ...mockDurum, subjectDetected: true };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-ozne-done")).toHaveTextContent("Petri plakası görünüyor");
  mockDurum = { ...mockDurum, izgaraDogrulanmadi: true };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-ozne-pending")).toHaveTextContent("Petri plakası aranıyor");
  mockDurum = { ...mockDurum, izgaraDogrulanmadi: false };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-ozne-done")).toHaveTextContent("Petri plakası görünüyor");
});

it("KARŞIT UX-083: kedi şeridinde ilerleme satırı YOK (kedi şeridi AYNEN)", async () => {
  const u = render(<AiProPanel patientName="Tekir" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "kedi" };
  await ilerle(3000);
  expect(u.queryByTestId("aipro-hazirlik-metni")).not.toBeNull();
  expect(u.queryByTestId("aipro-hazirlik-ilerleme")).toBeNull();
  expect(u.queryByText("Konum ölçülüyor")).toBeNull(); // 2.4.5 #33: hayvan aranırken ölçüm yoktur
  mockDurum = { ...mockDurum, subjectDetected: true };
  await ilerle(3000);
  expect(u.getByText("Konum ölçülüyor")).toBeTruthy(); // GK6 B23: cümle yalnız örnek satırları çizilirken susar
});
