// Author: mertaygn, cglrgrkn
/**
 * UX-046 (istem 136B G5b-3a, B1 AZ; mercek B): kalibrasyonsuz + görüntüsüz kamerada 50 sn "kamera açılıyor… görüntü bekleniyor" + "kamera
 * açık" + "fantom bulunamadı: numuneyi ortaya düz yerleştirin" — yanlış yere yönlendiriyordu; kalibrasyon yokluğu söylenmiyordu.
 * SÖZLEŞME: (a) kart "kalibrasyon yok" derse (sunucu `var: false`) başlat düğmesinin altında ve hazırlıkta "Kabin kalibre edilmedi …
 * «İşaretleri denetle»" — başlatma KAPATILMAZ (UX-095 / Y259); (b) web hazırlığında sunucu kamerası 10 sn kare vermezse (WS bağlıyken)
 * kamera kutusunda "Kamera görüntü vermiyor — … «Kameraları tara»"; ikisinde de numune yerleştirme ipucu (10 sn / 45 sn) BASTIRILIR.
 * GEÇ GELEN VERİ: kare gelince kutu ve ipucu normale döner. KARŞIT: WS kopukken "görüntü vermiyor" DENMEZ.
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
const KAL_YOK = "Kabin kalibre edilmedi — konum ölçülemez.";
const GORUNTU_YOK = "Kamera görüntü vermiyor — hazırlığı durdurup Kabin kamerası kartında «Kameraları tara»ya basın.";

it("KRİTİK UX-046 (a): kalibrasyon yok → nedeni başlatmadan ÖNCE söylenir, başlatma AÇIK; hazırlıkta numune ipucu YOK", async () => {
  mockKalYok = true;
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  expect(metin(u)).toContain(KAL_YOK);
  expect(u.getByLabelText("AI Pro otonom seansı başlat").props.accessibilityState).toEqual(expect.objectContaining({ disabled: false }));
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(48000);
  expect(u.queryByTestId("aipro-kalibrasyon-yok")).not.toBeNull();
  expect(metin(u)).not.toContain("Fantomu tepsinin ortasına");
  expect(metin(u)).not.toContain("Hâlâ bulunamadı");
});

it("KRİTİK UX-046 (b): web hazırlığında 10 sn kare yok → kamera kutusunda 'görüntü vermiyor'; numune ipucu YOK; kare gelince normale döner", async () => {
  const u = await fantomHazirlik();
  await ilerle(3000);
  expect(metin(u)).toContain("Sunucu kamerası açılıyor");
  await ilerle(6000);
  expect(metin(u)).toContain(GORUNTU_YOK);
  expect(metin(u)).not.toContain("Sunucu kamerası açılıyor");
  expect(metin(u)).not.toContain("Fantomu tepsinin ortasına");
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(metin(u)).not.toContain(GORUNTU_YOK);
  expect(metin(u)).toContain("Fantomu tepsinin ortasına düz yerleştirin");
});

it("KARŞIT UX-046: WS kopukken 'görüntü vermiyor' DENMEZ (kamera sağlam olabilir); kalibrasyon varken not YOK", async () => {
  mockWs = false;
  const u = await fantomHazirlik();
  await ilerle(12000);
  expect(metin(u)).not.toContain(GORUNTU_YOK);
  expect(u.queryByTestId("aipro-kalibrasyon-yok")).toBeNull();
});

it("KARŞIT UX-046: kedi ekranında kalibrasyon notu / görüntü yok iletisi YOK", async () => {
  mockKalYok = true;
  const u = render(<AiProPanel patientName="Tekir" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "kedi" };
  await ilerle(15000);
  expect(metin(u)).not.toContain(KAL_YOK);
  expect(metin(u)).not.toContain(GORUNTU_YOK);
});

it("KARŞIT UX-046: seans sürerken (sunucudan benimsenen) kalibrasyon notu çizilmez — hazırlık / başlatma iletisidir", async () => {
  mockKalYok = true;
  mockDurum = { active: true, localized: true, model: "fantom", method: "sabit_duzlem" };
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(6000);
  expect(u.queryByLabelText("AI Pro otonom seansı durdur")).not.toBeNull();
  expect(u.queryByTestId("aipro-kalibrasyon-yok")).toBeNull();
});
