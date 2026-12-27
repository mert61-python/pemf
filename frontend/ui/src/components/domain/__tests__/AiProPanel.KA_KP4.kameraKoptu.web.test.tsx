// Author: mertaygn, cglrgrkn
/**
 * KA KP4 (istem 112 · Y476): seans / hazırlık sürerken kabin kamerası kopunca ekranda son kare + "✓ Konumlandı" + "Güven %94" KALIYORDU
 * (bobinler durmuşken). Artık sunucu `kameraKoptu` der (status poll + WS `ai_vision`): kare alanının üstünde koyu zeminli ileti
 * (`ai.pro.kamera.koptu` — kritik metin), "Bulundu" / "Güven" / kalibrasyon rozeti GİZLİ; kamera dönünce 5 sn "yeniden bağlandı".
 * Düzen `AiProPanel.AP_B6.zamanAsimiIletisi.web.test.tsx` ile aynı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockAiVision: Record<string, unknown> | undefined;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async () => ({ status: "success" })),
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
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockAiVision, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "@/i18n";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockAiVision = undefined;
});
afterEach(() => jest.useRealTimers());

async function ilerle(sn: number) {
  if (mockAiVision) mockAiVision = { ...mockAiVision }; // yayın sürer: her saniye YENİ kare (DA-20: hazırlıktan önceki kare canlı sayılmaz)
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
}
async function petriHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  { const b = u.queryByLabelText("AI Pro otonom seansı başlat"); if (b) await act(async () => { fireEvent.press(b); }); } // UX-084: sunucu önizlemesi benimsendiyse ana düğme artık "Hazırlığı durdur" (yeniden başlatmaz)
  return u;
}
const KONUMLU = { active: false, hazirlikActive: true, model: "petri", localized: true, method: "sabit_duzlem" };

it("KRİTİK KP4: kameraKoptu → koyu zeminli ileti; 'Bulundu' / güven / kalibrasyon rozeti GİZLİ", async () => {
  mockDurum = { ...KONUMLU, kameraKoptu: false };
  mockAiVision = { detected: true, reliability: 0.94, imageW: 1920, imageH: 1080 };
  const u = await petriHazirlik();
  await ilerle(4);
  expect(u.queryAllByText(i18n.t("ai.pro.metrik.bulundu")).length).toBeGreaterThan(0);
  expect(u.queryByText("%94")).not.toBeNull();
  expect(u.queryByTestId("kalibrasyon-rozeti-duzlem-konumlandi") ?? u.queryByTestId(/kalibrasyon-rozeti-duzlem/)).not.toBeNull();
  mockDurum = { ...KONUMLU, kameraKoptu: true };
  await ilerle(4);
  const ileti = u.getByTestId("aipro-kamera-koptu");
  expect(ileti.props.accessibilityRole).toBe("alert");
  expect(u.getByText(i18n.t("ai.pro.kamera.koptu"))).toBeTruthy();
  expect(i18n.t("ai.pro.kamera.koptu")).toContain("bobinler durduruldu");
  expect(u.queryAllByText(i18n.t("ai.pro.metrik.bulundu"))).toHaveLength(0);
  expect(u.queryByText("%94")).toBeNull();
  expect(u.queryByTestId(/kalibrasyon-rozeti-duzlem/)).toBeNull();
});

it("KP4: kamera dönünce 5 sn 'yeniden bağlandı', sonra kalkar", async () => {
  mockDurum = { ...KONUMLU, kameraKoptu: true };
  const u = await petriHazirlik();
  await ilerle(4);
  expect(u.getByTestId("aipro-kamera-koptu")).toBeTruthy();
  mockDurum = { ...KONUMLU, kameraKoptu: false };
  await ilerle(3);
  expect(u.queryByTestId("aipro-kamera-koptu")).toBeNull();
  expect(u.getByText(i18n.t("ai.pro.kamera.yenidenBaglandi"))).toBeTruthy();
  await ilerle(6);
  expect(u.queryByTestId("aipro-kamera-yeniden-baglandi")).toBeNull();
});

it("KP4: WS ai_vision kameraKoptu da iletiyi açar (status gecikse bile)", async () => {
  mockDurum = { ...KONUMLU, kameraKoptu: false };
  mockAiVision = { detected: true, kameraKoptu: true };
  const u = await petriHazirlik();
  await ilerle(1);
  expect(u.getByTestId("aipro-kamera-koptu")).toBeTruthy();
  expect(u.queryByTestId("aipro-kamera-yeniden-baglandi")).toBeNull();
});
