// Author: mertaygn, cglrgrkn
/** AI Pro telefonda: çözümlenen kare canlı kameranın ÜSTÜNE çizilir (kamera sökülmez, kare akışı sürer); araştırma hattı telefonda yok ve bunu söyler. */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => ({ active: false, kediAiProSurusAcik: false })),
  apiPost: jest.fn(async () => ({ status: "success" })),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "phone-id") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: null, aiVisionFresh: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  const { View } = require("react-native");
  return {
    CameraView: R.forwardRef((_p: unknown, ref: unknown) => {
      R.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ base64: "AAAA" }) }));
      return R.createElement(View, { testID: "live-camera" });
    }),
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
  };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { Image, StyleSheet } from "react-native";

import { AiProPanel } from "../AiProPanel";

const realFetch = global.fetch;
beforeEach(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ status: "success", detected: false, catDetected: true, image_base64: "QUJD" }) })) as unknown as typeof fetch;
});
afterEach(() => { global.fetch = realFetch; jest.useRealTimers(); });

it("KRİTİK: hazırlıkta gelen kare canlı kameranın üstünde durur, kamera sökülmez", async () => {
  render(<AiProPanel patientName="Pamuk" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(screen.getByLabelText("AI Pro analiz ve öneri — kedi sürüşü kapalı")); });
  for (let i = 0; i < 6; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
  const frames = screen.UNSAFE_getAllByType(Image).filter((i: { props: { source?: { uri?: string } } }) => i.props.source?.uri === "data:image/jpeg;base64,QUJD");
  expect(frames).toHaveLength(1);
  expect(StyleSheet.flatten(frames[0].props.style).position).toBe("absolute");
  expect(screen.queryAllByTestId("live-camera")).toHaveLength(1);
});

it("araştırma: telefonda hangi cihazdan yapılacağı yazar", async () => {
  render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  expect(screen.queryAllByText(/^Bu modeller masaüstü kabin kamerası ister/)).toHaveLength(1);
});
