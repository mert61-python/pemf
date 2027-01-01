// Author: mertaygn, cglrgrkn
/**
 * UX-090 (istem 136B G5b-3a, B1 AZ; mercek B): araştırma AI Pro'sunda "Yeniden Konumla" ana düğmeyle (Hazırlığı Başlat) AYNI işi
 * yapıyordu — üstelik `start()`'ın kapılarını (model seçimi, fantom kalınlığı, örneksiz onayı) ATLAYARAK hazırlık açabiliyordu — ve
 * seans bitince yeşil "Konumlandı" kalıyordu. SÖZLEŞME: araştırmada (fantom / petri) düğme YOK; kedi ekranında AYNEN (işlev orada).
 * Y556: araştırma günlük işinde tıklama / kaydırma ARTMAZ (bir hedef eksildi).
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
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));

import i18n from "i18next";
import { act, render, fireEvent } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  return u;
}

it.each([["fantom"], ["petri"]] as const)("UX-090: araştırma (%s) — 'Yeniden Konumla' YOK; ana düğme VAR", async (model) => {
  const u = await ciz(<AiProPanel patientName="Örnek-1" secilebilirModeller={[model]} kullaniciKipi="researcher" />);
  expect(u.queryByLabelText(i18n.t("ai.pro.yenidenKonumla.etiket"))).toBeNull();
  expect(u.queryByText(i18n.t("ai.pro.yenidenKonumla.dugme"))).toBeNull();
  expect(u.queryByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma"))).not.toBeNull();
});

it("KARŞIT UX-090: kedi ekranında 'Yeniden Konumla' hazırlıkta VAR (boşta ana düğmeyle aynı işi yapardı)", async () => {
  const u = await ciz(<AiProPanel patientName="Tekir" />);
  expect(u.queryByLabelText(i18n.t("ai.pro.yenidenKonumla.etiket"))).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiketArastirma"))); });
  expect(u.queryByLabelText(i18n.t("ai.pro.yenidenKonumla.etiket"))).not.toBeNull();
  expect(u.queryByText(i18n.t("ai.pro.yenidenKonumla.dugme"))).not.toBeNull();
});
