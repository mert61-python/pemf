// Author: mertaygn, cglrgrkn
/**
 * INC-B-42 (Y703; A ekran taraması) — kedi AI Pro ekranında organ çipleri ~25 px, "Yeniden Konumla" ~30 px idi ve dar telefonda düğmenin yazısı
 * tek satıra sığmayıp KESİLİYORDU. KURAL: ikisi de en az `MIN`; düğme yazısı iki satıra iner.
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
import { StyleSheet } from "react-native";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  return u;
}

/** Asgari dokunma hedefi (px). */
const MIN = 44;
type Dugum = { props: { style?: unknown } };
const yukseklik = (d: Dugum): number => (StyleSheet.flatten(d.props.style as never) as { minHeight?: number } | undefined)?.minHeight ?? 0;

it("KRİTİK: organ çipleri, frekans seçenekleri ve 'Yeniden Konumla' ≥ 44 px; düğme yazısı iki satıra inebilir", async () => {
  const u = await ciz(<AiProPanel patientName="Tekir" />);
  const cipler = u.queryAllByLabelText(new RegExp(i18n.t("ai.pro.hedefOrganEtiket", { name: "" }).trim()));
  expect(cipler.length).toBeGreaterThan(3); // ARA DOĞRULAMA: çipler gerçekten çizildi
  expect(cipler.map(yukseklik).filter((y) => y < MIN)).toEqual([]);
  const frek = u.queryAllByTestId(/^aipro-frek-/);
  expect(frek.length).toBeGreaterThan(1);
  expect(frek.map(yukseklik).filter((y) => y < MIN)).toEqual([]);
  await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("ai.pro.dugme.baslatEtiket"))); }); // "Yeniden Konumla" hazırlıkta
  expect(yukseklik(u.getByLabelText(i18n.t("ai.pro.yenidenKonumla.etiket")))).toBeGreaterThanOrEqual(MIN);
  expect(u.getByText(i18n.t("ai.pro.yenidenKonumla.dugme")).props.numberOfLines).toBeUndefined(); // tarayıcıda satır sınırı yok
});
