// Author: mertaygn, cglrgrkn
/**
 * TE-16 (sahip 16-12; tezgâh 15-12 seans #65): koşulsuz kipte plaka makullikte REDDEDİLMİŞKEN (ızgara oturmadı) panel "Kuyu ✓ Bulundu
 * %99" gösteriyordu. Sunucu artık `izgaraDogrulanmadi` der (status + WS `ai_vision`): metrik "⚠ Doğrulanmadı", güven "—".
 * GEÇ GELEN VERİ: bayrak sonradan gelir / kalkar — her status okumasında ve her WS karesinde yeniden hesaplanır.
 * Düzen `AiProPanel.KA_KP4.kameraKoptu.web.test.tsx` ile aynı.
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
const bulundu = () => i18n.t("ai.pro.metrik.bulundu");
const dogrulanmadi = () => i18n.t("ai.pro.metrik.dogrulanmadi");

afterEach(async () => {
  await act(async () => { await i18n.changeLanguage("tr"); });
});

it("KRİTİK TE-16 GEÇ GELEN VERİ: makullik sonucu status'ta SONRADAN gelir → '✓ Bulundu %99' YENİDEN hesaplanır ('Doğrulanmadı', güven —)", async () => {
  mockDurum = { ...KONUMLU, izgaraDogrulanmadi: false };
  mockAiVision = { detected: true, reliability: 0.99, imageW: 1920, imageH: 1080 };
  const u = await petriHazirlik();
  await ilerle(3);
  expect(u.queryAllByText(bulundu()).length).toBeGreaterThan(0);
  expect(u.queryByText("%99")).not.toBeNull();
  // 15-12 #65: kuyular çizili, ızgara makullikte reddedildi — bayrak bir sonraki status okumasında gelir
  mockDurum = { ...KONUMLU, izgaraDogrulanmadi: true };
  await ilerle(3);
  expect(u.queryAllByText(bulundu())).toHaveLength(0);
  expect(u.getByText(dogrulanmadi())).toBeTruthy();
  expect(u.queryByText("%99")).toBeNull();
  // ızgara yeniden doğrulanınca AYNEN döner
  mockDurum = { ...KONUMLU, izgaraDogrulanmadi: false };
  await ilerle(3);
  expect(u.queryAllByText(bulundu()).length).toBeGreaterThan(0);
  expect(u.queryByText("%99")).not.toBeNull();
});

it("TE-16: WS ai_vision karesi izgaraDogrulanmadi taşırsa status gecikse de 'Doğrulanmadı'; EN katalog", async () => {
  mockDurum = { ...KONUMLU };
  mockAiVision = { detected: true, reliability: 0.99, izgaraDogrulanmadi: true };
  const u = await petriHazirlik();
  await ilerle(2);
  expect(u.getByText(dogrulanmadi())).toBeTruthy();
  expect(u.queryByText("%99")).toBeNull();
  await act(async () => { await i18n.changeLanguage("en"); });
  await ilerle(1);
  expect(i18n.t("ai.pro.metrik.dogrulanmadi")).toBe("⚠ Not verified");
  expect(u.getByText("⚠ Not verified")).toBeTruthy();
});

it("KARŞIT TE-16: alan yoksa (eski backend) ya da kamera koptuysa 'Doğrulanmadı' YOK", async () => {
  mockDurum = { ...KONUMLU };
  mockAiVision = { detected: true, reliability: 0.99 };
  const u = await petriHazirlik();
  await ilerle(2);
  expect(u.queryByText(dogrulanmadi())).toBeNull();
  expect(u.queryAllByText(bulundu()).length).toBeGreaterThan(0);
  mockDurum = { ...KONUMLU, kameraKoptu: true, izgaraDogrulanmadi: true };
  await ilerle(3);
  expect(u.queryByText(dogrulanmadi())).toBeNull();
  expect(u.getByTestId("aipro-kamera-koptu")).toBeTruthy();
});

it("KARŞIT TE-16: konum bulunmamışken (detected false) metrik '—' — bayrak 'Doğrulanmadı' göstermez", async () => {
  mockDurum = { ...KONUMLU, localized: false, izgaraDogrulanmadi: true };
  mockAiVision = { detected: false, reliability: 0, izgaraDogrulanmadi: true };
  const u = await petriHazirlik();
  await ilerle(2);
  expect(u.queryByText(dogrulanmadi())).toBeNull();
  expect(u.queryAllByText(bulundu())).toHaveLength(0);
});
