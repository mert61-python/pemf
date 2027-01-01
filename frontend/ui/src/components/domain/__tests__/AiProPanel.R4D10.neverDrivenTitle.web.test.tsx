// Author: mertaygn, cglrgrkn
/**
 * R4-D.10 (2.4.2 R4 mercek D, DÜŞÜK) — hiç SÜRÜLMEMİŞ seansta kayıp kutusunun başlığı "⏸ Sürüş duraklatıldı" demez.
 * KÖK: başlık koşulsuz `ai.pro.kayip.baslik`; hemen altındaki ayrıntı (`surusDurduNeden` = `ai.pro.sabitNumune.baslamadi`) "sürüş BAŞLAMADI"
 * diyordu — aynı kutuda çelişki. SÖZLEŞME: sunucu duraklatma yükünde `surusBaslamadi` (muhasebe "hiç sürülmedi") → başlık nötr
 * `ai.pro.kayip.baslikBaslamadi` ("Sürüş bekliyor — …"); sürüldüyse / bilinmiyorsa eski başlık AYNEN. Sürdür / Bitir / açıklama AYNEN.
 * GEÇ GELEN VERİ: yük her status okumasında gelir — başlık her okumada YENİDEN seçilir (iki sırada da). Düzen `AiProPanel.TE4…web` ile aynı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockV: Record<string, unknown> | undefined;
let mockPostYaniti: unknown = { status: "success" };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async () => mockPostYaniti),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockV, aiVisionFresh: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com" }),
}));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

import i18n from "@/i18n";
import { apiPost, platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const SEANS = { active: true, ownerClientId: "web-id", model: "petri", organId: 11 };

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...SEANS };
  mockV = undefined;
  mockPostYaniti = { status: "success" };
  (apiPost as jest.Mock).mockClear();
  (platformAlert as jest.Mock).mockClear();
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

async function ilerle(sn: number) {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
}
async function seansPaneli() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await ilerle(6);
  expect(u.queryByLabelText("AI Pro otonom deneyi durdur")).toBeTruthy(); // ön-doğrulama: seans sürüyor
  return u;
}


it("KRİTİK R4-D.10: hiç sürülmemiş seansta başlık NÖTR ('bekliyor'), ayrıntı 'sürüş BAŞLAMADI' ile çelişmez; Sürdür / Bitir AYNEN (TR + EN)", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "plaka", surusBaslamadi: true } };
  mockV = { surusDurduNeden: "Plaka doğrulanamadı — sürüş BAŞLAMADI (bobin hiç sürülmedi)." };
  const u = await seansPaneli();
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Sürüş bekliyor — plaka doğrulanamadı")).toBeTruthy();
  expect(u.queryByText(/Sürüş duraklatıldı/)).toBeNull();
  expect(u.getByTestId("aipro-kayip-surdur")).toBeTruthy();
  expect(u.getByTestId("aipro-kayip-bitir")).toBeTruthy();
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Driving on hold — the plate could not be verified")).toBeTruthy();
});

it("GEÇ GELEN VERİ: aynı seansta önce 'hiç sürülmedi', sonra (sürüş başladıktan sonraki kayıp) 'sürüldü' → başlık her okumada yeniden", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "plaka", surusBaslamadi: true } };
  const u = await seansPaneli();
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Sürüş bekliyor — plaka doğrulanamadı")).toBeTruthy();
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "hedef", surusBaslamadi: false } };
  await ilerle(3);
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Sürüş duraklatıldı — hedef görülmedi")).toBeTruthy();
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "plaka", surusBaslamadi: true } };
  await ilerle(3);
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Sürüş bekliyor — plaka doğrulanamadı")).toBeTruthy();
});

it("KARŞIT: alan YOKSA (eski sunucu) ya da duraklatma etkin değilken bayrak gelse başlık 'duraklatıldı' AYNEN / kutu yok", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "kamera" } };
  const u = await seansPaneli();
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getByText("Sürüş duraklatıldı — kabin kamerası görüntü vermedi")).toBeTruthy();
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: false, neden: "", surusBaslamadi: true } };
  await ilerle(3);
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
});
