// Author: mertaygn, cglrgrkn
/**
 * INC-B-18 (erken inceleme B:G5b-3a G5b3a-2 / PUI-02 / O1, Y650) — panel tarafı: UX-046 "Kamera görüntü vermiyor — hazırlığı durdurup Kabin
 * kamerası kartında «Kameraları tara»ya basın" iletisi, UX-088 özet kipinde "seçili + bağlı" diye GİZLİ olan karta yönlendiriyordu (ileti
 * neredeyse her gösterildiğinde kart gizliydi). SÖZLEŞME: kamera kare vermiyor / koptu / hazırlık KAMERA hatasıyla durdu → karta `sorun`
 * gider (kart gizlenmez); sorun görüldükten sonra hazırlık durdurulsa da (ileti "durdurup" der) kamera yeniden kare verene dek açık kalır.
 * GEÇ GELEN VERİ: durum / kare sonradan gelir — her çizimde yeniden hesaplanır. KARŞIT: kamera dışı hazırlık hatası, sorunsuz akış → `false`.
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

it("KRİTİK INC-B-18: 10 sn kare yok → karta sorun gider; hazırlık durdurulunca da AÇIK kalır; kamera kare verince kalkar", async () => {
  const u = await fantomHazirlik();
  expect(sorun(u)).toBe("false");
  await ilerle(9000);
  expect(metin(u)).toContain("Kamera görüntü vermiyor");
  expect(sorun(u)).toBe("true");
  await act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); });
  mockDurum = { active: false, localized: false, hazirlikActive: false, model: "fantom" };
  await ilerle(3000);
  expect(metin(u)).not.toContain("Kamera görüntü vermiyor"); // ileti hazırlıkla gider…
  expect(sorun(u)).toBe("true"); // …kart («Kameraları tara») kalır
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
});

it("KRİTİK INC-B-18: hazırlık KAMERA hatasıyla durdu (kamera_bulunamadi) → karta sorun gider; kamera dışı hata (model_yukleme) → gitmez", async () => {
  let u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Seçili kabin kamerası bağlı değil.", hazirlikHataKodu: "kamera_bulunamadi" };
  await ilerle(3000);
  expect(sorun(u)).toBe("true");
  u.unmount();
  mockVision = undefined;
  u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Model yüklenemedi.", hazirlikHataKodu: "model_yukleme" };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
  u.unmount();
  mockVision = undefined;
  u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Eski sunucu: kodsuz hata." };
  await ilerle(3000);
  expect(sorun(u)).toBe("false"); // eski sunucu kod göndermez → kamera sorunu sayılmaz
});

it("INC-B-18: kamera koptu (KA KP4) → karta sorun gider", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom", kameraKoptu: true };
  await ilerle(3000);
  expect(sorun(u)).toBe("true");
});
