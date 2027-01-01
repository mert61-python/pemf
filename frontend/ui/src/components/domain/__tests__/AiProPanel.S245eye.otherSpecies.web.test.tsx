// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz bulgusu R2-40, AI Pro bölümü: veterinerin AI Pro'su kedi modelidir; seçili hasta köpekken uyarısız açılıyordu. Uyarı başlatmadan önce
 * yazar ve hiçbir şeyi kapatmaz: başlatma düğmesi uyarısız hâldekiyle aynıdır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
const mockDurum = { active: false, localized: false };
const mockPost = jest.fn(async (..._a: unknown[]): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => {
    if (yol === "/ai/hazirlik") return { moduller: ["em_petri", "petri_yolo", "em_fantom", "fantom_yolo"].map((modul) => ({ modul, hazir: true })) };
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
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

let mockPatient: { id: string; name: string; species?: string } | null = null;
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: mockPatient }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { AiProPanel } from "../AiProPanel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const START = /^AI Pro otonom (seansı|deneyi) başlat$/;
async function open(models: ("kedi" | "petri" | "fantom")[], species?: string, card?: RegExp) {
  mockPatient = { id: "h1", name: "Duman", species };
  const u = render(<AiProPanel patientName="Duman" secilebilirModeller={models} kullaniciKipi={card ? "researcher" : "veterinarian"} />);
  await act(async () => {});
  if (card) await act(async () => { fireEvent.press(u.getByLabelText(card)); });
  const warning = u.queryByTestId("ai-pro-baska-tur");
  const start = u.getByLabelText(START).props.accessibilityState ?? null;
  return { warning: warning !== null, u, start };
}

it("KRİTİK: veterinerde seçili hasta köpekse AI Pro'nun kediler için hazırlandığı yazar; başlatma düğmesi kedidekiyle aynı", async () => {
  const dog = await open(["kedi"], "Köpek");
  expect([dog.warning, dog.u.queryByText(T("ai.hub.baskaTur.kedi", { ad: "Duman", tur: "Köpek" })) !== null]).toEqual([true, true]);
  dog.u.unmount();
  const cat = await open(["kedi"], "Kedi");
  expect([cat.warning, cat.start]).toEqual([false, dog.start]);
});

it("araştırmada seçilen modele bakar: fantom örneğiyle petri modelinde yazar, fantom modelinde yazmaz", async () => {
  const petri = await open(["fantom", "petri"], "Fantom", /Petri Kuyu/);
  expect([petri.warning, petri.u.queryByText(T("ai.hub.baskaTur.petri", { ad: "Duman", tur: "Fantom" })) !== null]).toEqual([true, true]);
  petri.u.unmount();
  expect((await open(["fantom", "petri"], "Fantom", /Fantom/)).warning).toBe(false);
});

it("KARŞIT: türü yazılmamış hastada ve hasta seçilmeden susar", async () => {
  const unknown = await open(["kedi"], undefined);
  expect(unknown.warning).toBe(false);
  mockPatient = null;
  await act(async () => { unknown.u.rerender(<AiProPanel patientName="Duman" secilebilirModeller={["kedi"]} kullaniciKipi="veterinarian" />); });
  expect(unknown.u.queryByTestId("ai-pro-baska-tur") !== null).toBe(false);
});
