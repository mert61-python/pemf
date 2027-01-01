// Author: mertaygn, cglrgrkn
/**
 * DS-07 — AI Pro onayı: seans kaydına yazılacak ad onay penceresinde görünür ve `/ai/pro/approve` ile gider (seans satırının `operator_name`i
 * boş kalıyordu, raporun "Veteriner" satırı boştu). Ad verilmezse (hayvan sahibi, adsız hesap) satır da alan da yoktur.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = {};
let mockHazirlik: () => Promise<unknown> = async () => ({ moduller: [] });
const mockPost = jest.fn(async (yol: string, _g?: unknown): Promise<unknown> => {
  if (yol === "/ai/pro/propose") {
    return {
      proposalId: "p-1",
      specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
        e_field: 0, model: "petri", target_label: "Kuyu C6", odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      meta: {},
      expiresAt: 0,
    };
  }
  return { status: "success" };
});
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => {
    if (yol === "/ai/hazirlik") return mockHazirlik();
    return mockDurum;
  }),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
let mockEposta: string | null = "a@x.com";
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: mockEposta }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

const BOS = { active: false, localized: false, model: "petri" };
const LOKAL = { ...BOS, localized: true, hazirlikActive: true };

beforeEach(() => {
  jest.useFakeTimers();
  mockEposta = "a@x.com";
  mockDurum = { ...BOS };
  mockHazirlik = async () => ({ moduller: [{ modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] });
  mockPost.mockClear();
});
afterEach(() => jest.useRealTimers());

async function oneriAc(kip: string, ad?: string, sure?: string) {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi={kip} sessionPerson={ad} />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  if (sure !== undefined) await act(async () => { fireEvent.changeText(u.getByDisplayValue("20"), sure); });
  await act(async () => { fireEvent.press(u.getByLabelText(/^AI Pro otonom (seansı|deneyi) başlat$/)); });
  mockDurum = { ...LOKAL };
  for (let i = 0; i < 4; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
  return u;
}
const onaylar = () => mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/approve").map((k) => k[1]);

it.each([["researcher", "Araştırmacı: Ada Demir"], ["veterinarian", "Veteriner: Ada Demir"]])("KRİTİK (%s): ad onay penceresinde yazar ve onayla gider", async (kip, satir) => {
  const u = await oneriAc(kip, "Ada Demir");
  expect(u.getByTestId("ai-onay-seansi-yapan").props.children).toBe(satir);
  await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
  expect(onaylar()).toEqual([{ proposal_id: "p-1", operator_email: "a@x.com", operator_name: "Ada Demir" }]);
});

it("KARŞIT: ad yoksa satır da alan da yok", async () => {
  const u = await oneriAc("researcher");
  expect(u.queryByTestId("ai-onay-seansi-yapan")).toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
  expect(onaylar()).toEqual([{ proposal_id: "p-1", operator_email: "a@x.com" }]);
});

it("GEÇ GELEN VERİ: ad pencere açıkken gelirse satır çizilir ve o ad gider", async () => {
  const u = await oneriAc("researcher");
  await act(async () => {
    u.rerender(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" sessionPerson="Ada Demir" />);
  });
  expect(u.getByTestId("ai-onay-seansi-yapan").props.children).toBe("Araştırmacı: Ada Demir");
  await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
  expect(onaylar()).toEqual([{ proposal_id: "p-1", operator_email: "a@x.com", operator_name: "Ada Demir" }]);
});

it("oturum e-postası yokken onay boş e-postayla gider (alan düşmez)", async () => {
  mockEposta = null;
  const u = await oneriAc("researcher", "Ada Demir");
  await act(async () => { fireEvent.press(u.getByTestId("ai-onay-onayla")); });
  expect(onaylar()).toEqual([{ proposal_id: "p-1", operator_email: "", operator_name: "Ada Demir" }]);
});

it.each([["20", 20], ["35", 35]])("öneri isteğindeki süre: kutu %j → %i dk", async (kutu, dk) => {
  await oneriAc("researcher", undefined, kutu);
  const g = mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/propose").map((k) => (k[1] as { duration_minutes: number }).duration_minutes);
  expect(g.length).toBeGreaterThan(0);
  expect(new Set(g)).toEqual(new Set([dk]));
});
