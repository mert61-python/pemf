// Author: mertaygn, cglrgrkn
/**
 * INC-B-31 (erken inceleme B:G5b-3c DG-3 / PUI-3, Y670 DÜŞÜK kuyruğu): ana düğmenin SOLUKLUĞU kilitle (`toggleKilitli`) hizalı değildi —
 * `!running` şartı yoktu → AI Pro SÜRERKEN "Durdur"a basılıp istek beklenirken (busy) etkin Durdur düğmesi %50 soluk, pasif gibi
 * görünüyordu (Y47: kilit yalnız BAŞLATMA yönünde; durdurma her an basılabilir ve öyle görünür). SÖZLEŞME: soluk ⇔ pasif.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
const mockCagri: { yol: string; govde: unknown }[] = [];
let mockIsaret: unknown = { status: "success", isaret: { gecerli: true, yazildi: true, eylem: null } };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async (yol: string, govde: unknown) => {
    mockCagri.push({ yol, govde });
    return yol === "/ai/pro/kalibrasyon/isaret" ? mockIsaret : { status: "success" };
  }),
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

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import i18n from "@/i18n";

import { colors } from "@/theme/tokens";

import { AiProPanel } from "../AiProPanel";


beforeEach(() => {
  jest.useFakeTimers();
  mockCagri.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
});

async function ilerle(sn: number) {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
}
const dokunulur = (u: ReturnType<typeof render>, etiket: string) => u.queryByLabelText(etiket);

it("KRİTİK INC-B-31 (DG-3): sürüş sürerken Durdur isteği beklenirken düğme ETKİN ve SOLUK DEĞİL (soluk ⇔ pasif)", async () => {
  mockDurum = { active: true, hazirlikActive: false, model: "petri", localized: true };
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await ilerle(3);
  const etiket = i18n.t("ai.pro.dugme.durdurEtiketArastirma");
  expect(u.queryByLabelText(etiket)).not.toBeNull();
  const { apiPost } = jest.requireMock("@/services/apiClient") as { apiPost: jest.Mock };
  apiPost.mockImplementationOnce(() => new Promise(() => {})); // /ai/pro/stop beklemede (busy)
  await act(async () => { fireEvent.press(u.getByLabelText(etiket)); await Promise.resolve(); });
  const d = dokunulur(u, etiket);
  expect(d).not.toBeNull();
  expect(d!.props.accessibilityState).toEqual(expect.objectContaining({ busy: true, disabled: false }));
  // kapalı düğmenin gri zemini DEĞİL, kırmızı kenar
  expect(StyleSheet.flatten(d!.props.style).borderColor).toBe(colors.dangerLine);
  expect(StyleSheet.flatten(d!.props.style).backgroundColor).not.toBe(colors.surfaceAlt);
});
