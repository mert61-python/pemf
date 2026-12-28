// Author: mertaygn, cglrgrkn
/**
 * TE-1 (Y522) — MOBİL hazırlık iptali: `vazgec` artık söz döndürür (web'de "İşaretleri denetle" kameranın bırakılmasını bekler); mobilde
 * kare akışı panelin kendisidir → SUNUCU önizlemesi durdurulmaz (`/ai/pro/hazirlik/durdur` YOK), söz hemen çözülür, hazırlık biter.
 * Düzen (mock'lar) `AiProPanel.KA_KP10.oneriKapatHazirlikSurer.mobil.test.tsx` ile aynı (kedi, telefon kamerası).
 */
let mockDurum: Record<string, unknown> = { active: false };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => mockDurum),
  apiPost: jest.fn(async (yol: string) => {
    if (yol === "/ai/pro/propose") {
      return {
        proposalId: "p1",
        specs: {
          organ_id: 2, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7],
          D: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0.07, model: "kedi",
        },
        meta: {},
        expiresAt: 0,
      };
    }
    return { status: "success" };
  }),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "benim-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return {
    CameraView: React2.forwardRef((_p: unknown, ref: unknown) => {
      React2.useImperativeHandle(ref, () => ({
        takePictureAsync: async () => ({ base64: "AAAA" }),
      }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { apiPost, platformConfirm } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const cagrilar = (yol: string) => (apiPost as jest.Mock).mock.calls.filter((c) => c[0] === yol);

const gercekFetch = global.fetch;
beforeAll(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ status: "success", detected: true, catDetected: true, reliability: 0.9 }),
  })) as unknown as typeof fetch;
});
afterAll(() => { global.fetch = gercekFetch; jest.useRealTimers(); });

beforeEach(() => {
  (apiPost as jest.Mock).mockClear();
  (platformConfirm as jest.Mock).mockClear();
  (global.fetch as jest.Mock).mockClear();
  mockDurum = { active: false, kediAiProSurusAcik: false };
});

async function ilerlet(n = 30) {
  for (let i = 0; i < n; i++) {
    await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
  }
}

it("TE-1 (Y522) mobil: hazırlık iptali SUNUCU önizlemesi durdurmaz (mobilde kare akışı panelin kendisi) — vazgeç yine söz döndürür", async () => {
  (global.fetch as jest.Mock).mockImplementation(async () => ({ ok: true, json: async () => ({ status: "success", detected: false, catDetected: false }) }));
  const u = render(<AiProPanel />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro analiz ve öneri — kedi sürüşü kapalı")); });
  await ilerlet();
  await act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); });
  await ilerlet();
  expect(cagrilar("/ai/pro/hazirlik/durdur")).toHaveLength(0);
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).toBeNull();
});
