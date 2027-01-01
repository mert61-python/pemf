// Author: mertaygn, cglrgrkn
/**
 * Y782 — yavaş bilgisayarda konum ölçümü sürüş sınırına yetişmezse sunucu sürüşü `kayipDuraklatma.neden = "yavas"` ile duraklatır.
 * Kutu bunu "hedef ya da kamera kaybı" diye anlatmaz: başlık ölçümün uzun sürdüğünü, açıklama ne yapılacağını söyler. Ayrıntılı sunucu metni
 * (yalnız web) geldiyse aynı şey iki kez yazılmaz. Sürdür / Bitir AYNEN. GEÇ GELEN VERİ: neden her okumada yeniden seçilir.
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

const AYRINTI =
  "Konum ölçümü bu bilgisayarda çok uzun sürdü — bobinler durduruldu. Açık başka programları kapatın; kabin güvenliyse Sürdür'e basın. Yinelenirse teknik desteğe bildirin.";
const ACIKLAMA_TR =
  "Açık başka programları kapatın. Kabinde el ya da nesne yoksa Sürdür'e basın; deneyi bitirmek için Bitir. Yinelenirse teknik desteğe bildirin.";
const ACIKLAMA_EN =
  "Close other open programs. If there are no hands or objects in the cabin, press Resume; press End to finish the experiment. If it happens again, tell technical support.";
const GORUNTU = /Görüntü geri gelse de/;
/** Uyarı kutusunun ilk yazısı: başlık. */
const baslik = (u: Awaited<ReturnType<typeof seansPaneli>>) => within(u.getByTestId("aipro-kayip-duraklatildi")).getAllByText(/./)[0].props.children;

it("KRİTİK Y782: ölçüm yavaşsa kutu nedeni ve yapılacağı söyler, kayıp demez; Sürdür / Bitir durur (TR + EN)", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "yavas", surusBaslamadi: false } };
  const u = await seansPaneli();
  expect(baslik(u)).toBe("Sürüş duraklatıldı — konum ölçümü bu bilgisayarda çok uzun sürdü");
  expect(u.getByText(ACIKLAMA_TR)).toBeTruthy();
  expect(u.queryByText(GORUNTU)).toBeNull();
  expect(u.getByTestId("aipro-kayip-surdur")).toBeTruthy();
  expect(u.getByTestId("aipro-kayip-bitir")).toBeTruthy();
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(baslik(u)).toBe("Driving paused — measuring the position took too long on this computer");
  expect(u.getByText(ACIKLAMA_EN)).toBeTruthy();
});

it("Y782: sunucunun ayrıntılı metni geldiyse yapılacak bir kez yazılır; bobin hiç sürülmediyse başlık 'bekliyor'", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "yavas", surusBaslamadi: true } };
  mockV = { surusDurduNeden: AYRINTI };
  const u = await seansPaneli();
  expect(baslik(u)).toBe("Sürüş bekliyor — konum ölçümü bu bilgisayarda çok uzun sürdü");
  expect(within(u.getByTestId("aipro-kayip-duraklatildi")).getAllByText(AYRINTI)).toHaveLength(1);
  expect(u.queryByText(ACIKLAMA_TR)).toBeNull();
  expect(u.queryByText(GORUNTU)).toBeNull();
});

it("GEÇ GELEN VERİ + KARŞIT: neden sonradan değişince başlık ve açıklama birlikte değişir; hedef kaybında eski açıklama AYNEN", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "hedef", surusBaslamadi: false } };
  const u = await seansPaneli();
  expect(baslik(u)).toBe("Sürüş duraklatıldı — hedef görülmedi");
  expect(u.getByText(GORUNTU)).toBeTruthy();
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "yavas", surusBaslamadi: false } };
  await ilerle(3);
  expect(baslik(u)).toBe("Sürüş duraklatıldı — konum ölçümü bu bilgisayarda çok uzun sürdü");
  expect(u.queryByText(GORUNTU)).toBeNull();
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "hedef", surusBaslamadi: false } };
  mockV = { surusDurduNeden: "Hedef görülmedi." };
  await ilerle(3);
  expect(u.getByText(GORUNTU)).toBeTruthy();
});
