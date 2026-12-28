// Author: mertaygn, cglrgrkn
/**
 * UX-089 (istem 136B G5b-3a, B1 AZ; mercek B) — bobin tablosu kolu: araştırma panelinde boştayken 7 satır "0 Hz 0% 0°" sayfayı uzatıyordu.
 * SÖZLEŞME: araştırmada seans sürmüyorken tablo katlı ("Bobin ayrıntısı"; dokununca açılır / kapanır); kedi ekranında tablo AYNEN açık.
 * (Seans sürerken tablo açık — AiProPanel.YS2d_B3 KARŞIT kolu.) Y556: boştaki panelde kaydırma azaldı, tık artmadı.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : { active: false, localized: false },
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
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => ({ KabinKalibrasyonuKarti: () => null }));

import { act, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  return u;
}

it.each([
  ["araştırma", { patientName: "Örnek-1", secilebilirModeller: ["petri" as const], kullaniciKipi: "researcher" }],
  ["kedi", { patientName: "Tekir" }],
])("KRİTİK UX-089: boşta 0'lı bobin tablosu YOK (%s)", async (_ad, props) => {
  const u = await ciz(<AiProPanel {...props} />);
  expect(u.queryByTestId("ai-pro-ayarlar")).not.toBeNull(); // ARA DOĞRULAMA: panel çizildi
  expect(u.queryByTestId("ai-pro-bobin-satirlari")).toBeNull();
  expect(u.queryByTestId("ai-pro-bobin-ayrintisi-ac")).toBeNull();
  expect(u.queryByText("Bobin durumu")).toBeNull();
  expect(u.queryAllByText(/^%0$|^0 Hz$/)).toHaveLength(0);
});
