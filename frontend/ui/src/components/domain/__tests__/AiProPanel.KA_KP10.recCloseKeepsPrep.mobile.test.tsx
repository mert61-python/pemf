// Author: mertaygn, cglrgrkn
/**
 * KA KP10 (istem 112) — MOBİL: öneri penceresi X ile kapatılınca hazırlık SÜRER (telefon kare akışı yeniden başlar, taze lokalizasyon
 * istenir, hastasız onay yeniden sorulmaz). Düzen `AiProPanel.Y142…` ile aynı (kedi, telefon kamerası). Y142: kedi sürüşü kapalı kalır —
 * pencere "Onayla"yı sürüş başlatmayan etiketle gösterir (bu test sürüş açmaz).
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
  useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, aiVisionData: null, aiVisionFresh: false }),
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

it("KRİTİK KP10 mobil: X → kare akışı ve taze lokalizasyon yeniden başlar, öneri taze ölçümle yeniden gelir, hastasız onay bir kez", async () => {
  const u = render(<AiProPanel />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro analiz ve öneri — kedi sürüşü kapalı")); });
  await ilerlet();
  expect(platformConfirm).toHaveBeenCalledTimes(1);
  expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
  expect(u.getByLabelText("Yapay zekâ seans önerisi onay penceresi")).toBeTruthy();
  const kalibre0 = cagrilar("/ai/pro/calibrate").length;
  await ilerlet(5);
  const kare0 = (global.fetch as jest.Mock).mock.calls.length; // pencere açıkken kare akışı durdu
  await ilerlet(5);
  expect((global.fetch as jest.Mock).mock.calls.length).toBe(kare0);
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerlet();
  expect(cagrilar("/ai/pro/calibrate")).toHaveLength(kalibre0 + 1);
  expect((global.fetch as jest.Mock).mock.calls.length).toBeGreaterThan(kare0);
  // TE-9 (tezgâh 15-12): kapatılan öneri konum değişmeden KENDİLİĞİNDEN açılmaz — "Öneriyi göster" ile taze ölçümle yeniden istenir
  expect(cagrilar("/ai/pro/propose")).toHaveLength(1);
  await act(async () => { fireEvent.press(u.getByTestId("aipro-oneriyi-goster")); });
  await ilerlet();
  expect(cagrilar("/ai/pro/propose")).toHaveLength(2);
  expect(platformConfirm).toHaveBeenCalledTimes(1);
});
