// Author: mertaygn, cglrgrkn
/**
 * TE-16 — MOBİL karşıt: telefon araştırma modeli (petri ızgarası) sürmez; kare yanıtı `izgaraDogrulanmadi` taşısa bile telefondaki kedi
 * metriği "Bulundu" AYNEN (bayrak yalnız web panelinde). Düzen `AiProPanel.KA_KP10.recCloseKeepsPrep.mobile.test.tsx` ile aynı.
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

import i18n from "@/i18n";

import { AiProPanel } from "../AiProPanel";

const gercekFetch = global.fetch;
beforeAll(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ status: "success", detected: true, catDetected: true, reliability: 0.9, izgaraDogrulanmadi: true }),
  })) as unknown as typeof fetch;
});
afterAll(() => { global.fetch = gercekFetch; jest.useRealTimers(); });

it("KARŞIT TE-16 mobil: kare yanıtındaki ızgara bayrağı telefonda 'Doğrulanmadı' yapmaz (kedi metriği AYNEN)", async () => {
  mockDurum = { active: false, kediAiProSurusAcik: false };
  const u = render(<AiProPanel />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro analiz ve öneri — kedi sürüşü kapalı")); });
  // ölçüm paneli hazırlıkta çizilir; öneri gelince hazırlık biter → her adımda bakılır
  let bulundu = 0;
  for (let i = 0; i < 12; i++) {
    await act(async () => { jest.advanceTimersByTime(500); await Promise.resolve(); });
    expect(u.queryByText(i18n.t("ai.pro.metrik.dogrulanmadi"))).toBeNull();
    bulundu += u.queryAllByText(i18n.t("ai.pro.metrik.bulundu")).length;
  }
  expect(bulundu).toBeGreaterThan(0);
});
