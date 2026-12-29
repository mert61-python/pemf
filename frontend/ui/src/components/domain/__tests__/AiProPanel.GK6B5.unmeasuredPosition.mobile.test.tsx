// Author: mertaygn, cglrgrkn
/** GK6 (B5) — telefon: kare yanıtı konum bulmadıysa güven ve konum kutuları "—", bulduysa ölçülmüş 0 "0". Web ikizi: `…unmeasuredPosition.web`. */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ active: false, kediAiProSurusAcik: true })),
  apiPost: jest.fn(async (yol: string) => (yol === "/ai/pro/propose" ? null : { status: "success" })),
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
  const React2 = jest.requireActual("react");
  return {
    CameraView: React2.forwardRef((_p: unknown, ref: unknown) => {
      React2.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ base64: "AAAA" }) }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { AiProPanel } from "../AiProPanel";

let yanit: Record<string, unknown>;
const gercekFetch = global.fetch;
beforeAll(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => yanit })) as unknown as typeof fetch;
});
afterAll(() => { global.fetch = gercekFetch; jest.useRealTimers(); });

it("KRİTİK: konumsuz yanıtta dört kutu '—'; konum bulununca değer, ölçülmüş 0 '0'", async () => {
  yanit = { status: "success", detected: false, catDetected: true, reliability: 0, target: { x: 0, y: 0, z: 0 } };
  const u = render(<AiProPanel patientName="Tekir" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  const bekle = async () => { for (let i = 0; i < 12; i++) await act(async () => { jest.advanceTimersByTime(500); await Promise.resolve(); }); };
  const olcumler = () => {
    const yazilar = within(u.getByTestId("ai-pro-olcum")).getAllByText(/./).map((n) => String(n.props.children));
    return ["Güven", "X (mm)", "Y (mm)", "Z (mm)"].map((ad) => yazilar[yazilar.indexOf(ad) + 1]);
  };
  await bekle();
  expect(global.fetch).toHaveBeenCalled();
  expect(olcumler()).toEqual(["—", "—", "—", "—"]);
  yanit = { status: "success", detected: true, catDetected: true, reliability: 0.9, target: { x: 0, y: 12.5, z: 0 } };
  await bekle();
  expect(olcumler()).toEqual(["%90", "0", "12,5", "0"]);
});
