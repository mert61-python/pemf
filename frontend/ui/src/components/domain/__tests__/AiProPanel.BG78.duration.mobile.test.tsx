// Author: mertaygn, cglrgrkn
/**
 * BG78 (Y777) — TELEFON yolu: hazırlık sürerken süre kutusu bozulursa ardışık doğrulama tamamlansa da öneri istenmez; kutu düzelince
 * sıradaki karede yeni süreyle istenir. Düzen `AiProPanel.KA_KP10…mobil` ile aynı (kedi, telefon kamerası, kare akışı).
 */
let mockStatus: Record<string, unknown> = { active: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => mockStatus),
  apiPost: jest.fn(async (path: string) => (path !== "/ai/pro/propose" ? { status: "success" } : {
    proposalId: "p1",
    specs: { organ_id: 2, duration_minutes: 15, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0.07, model: "kedi" },
    meta: {},
    expiresAt: 0,
  })),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "phone-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return {
    CameraView: R.forwardRef((_p: unknown, ref: unknown) => {
      R.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ base64: "AAAA" }) }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { apiPost, platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const REASON = "Süre en az 1 dakika olmalı ve tam sayı yazılmalı.";
const START = "AI Pro analiz ve öneri — kedi sürüşü kapalı";
const sent = (path: string) => (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === path).map((c) => c[1]);
const realFetch = global.fetch;
beforeAll(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ status: "success", detected: true, catDetected: true, reliability: 0.9 }),
  })) as unknown as typeof fetch;
});
afterAll(() => { global.fetch = realFetch; jest.useRealTimers(); });
beforeEach(() => {
  (apiPost as jest.Mock).mockClear();
  (platformAlert as jest.Mock).mockClear();
  mockStatus = { active: false, kediAiProSurusAcik: false };
});
const run = async (n: number) => {
  for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};

it("KRİTİK SIRA: hazırlıkta süre bozulursa öneri istenmez ve şerit nedeni söyler; düzelince sıradaki karede yeni süreyle istenir", async () => {
  const u = render(<AiProPanel patientName="Pamuk" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(START)); });
  await act(async () => { fireEvent.press(u.getByTestId("aipro-ayarlar-degistir")); });
  await act(async () => { fireEvent.changeText(u.getByTestId("aipro-duration"), "0,5"); });
  await run(30);
  expect(sent("/ai/pro/calibrate")).toHaveLength(1); // hazırlık açık, kareler akıyor
  expect(sent("/ai/pro/propose")).toEqual([]);
  expect(u.getByTestId("aipro-hazirlik-metni")).toHaveTextContent(REASON);
  await act(async () => { fireEvent.changeText(u.getByTestId("aipro-duration"), "15"); });
  await run(10);
  expect(sent("/ai/pro/propose").map((b) => b.duration_minutes)).toEqual([15]);
});

it("KRİTİK: olmaz süreyle basınca telefon hazırlığı da başlamaz (kamera açılmaz, taze ölçüm istenmez)", async () => {
  const u = render(<AiProPanel patientName="Pamuk" />);
  await act(async () => {});
  await act(async () => { fireEvent.changeText(u.getByTestId("aipro-duration"), "0"); });
  await act(async () => { fireEvent.press(u.getByLabelText(START)); });
  await run(5);
  expect(sent("/ai/pro/calibrate")).toEqual([]);
  expect(platformAlert).toHaveBeenCalledWith("Geçersiz değer", `${REASON} Seans başlamadı.`);
});
