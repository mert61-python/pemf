// Author: mertaygn, cglrgrkn
/**
 * UX-036 (istem 136B G5b-3a, B1 AZ; mercek B): "Örnek seçilmedi — … sahipsiz kaydedilecek" sorusu Başlat'a basınca çıkıyordu; örnek seçici
 * sayfanın en üstündeydi. SÖZLEŞME: araştırmada örnek seçili değilse model kartlarının ÜSTÜNDE akışın 1. adımı — [Örnek seçin] seçiciyi
 * panelin içinde açar (PatientGate'in seçicisi, `OrnekSecici`), [Örneksiz devam et] AÇIK karar verir ve Başlat'ta soru yeniden SORULMAZ
 * (denetim izi bilinçli karar olarak KALIR — öne alındı). Karar verilmediyse Başlat'taki soru yedek olarak AYNEN. Örnek seçiliyse satır
 * yok; kedi ekranı AYNEN. Y556: örneksiz deney 3 tık (Başlat + pencere "Örneksiz başlat") → 2 tık, pencere yok; örnek seçimi kaydırmasız.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
const mockPost = jest.fn(async (_yol: string, _g?: unknown): Promise<unknown> => ({ status: "success" }));
const mockConfirm = jest.fn(async () => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : yol.split("?")[0] === "/patients"
        ? { data: [{ id: "p7", name: "Örnek-7" }] }
        : { active: false, localized: false },
  ),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: (...a: unknown[]) => (mockConfirm as unknown as (...b: unknown[]) => unknown)(...a),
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
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: false, isResearcher: true }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockPost.mockClear();
  mockConfirm.mockClear();
});
afterEach(() => jest.useRealTimers());

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  return u;
}
const baslatildi = () => mockPost.mock.calls.filter((k) => k[0] === "/ai/pro/hazirlik/baslat").length;

it("KRİTİK UX-036: örneksizken akışın 1. adımı panelde; 'Örneksiz devam et' AÇIK karar → Başlat'ta soru YOK, hazırlık başlar", async () => {
  const u = await ciz(<AiProPanel patientName="" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  expect(u.queryByTestId("aipro-ornek-adimi")).not.toBeNull();
  expect(u.queryByText("Analiz için önce bir örnek seçin — sonuç o kayda işlenecek.")).not.toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("aipro-orneksiz-devam")); });
  expect(u.queryByTestId("aipro-orneksiz-karar")).not.toBeNull();
  expect(u.queryByTestId("aipro-orneksiz-devam")).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(baslatildi()).toBe(1);
});

it("KARŞIT UX-036: karar verilmediyse Başlat'taki örneksiz sorusu yedek olarak AYNEN (vazgeçince başlamaz)", async () => {
  mockConfirm.mockResolvedValueOnce(false);
  const u = await ciz(<AiProPanel patientName="" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  expect(mockConfirm).toHaveBeenCalledTimes(1);
  expect(baslatildi()).toBe(0);
});

it("UX-036: [Örnek seçin] seçiciyi panelin İÇİNDE açar (liste + arama), seçim seçiciyi kapatır", async () => {
  const u = await ciz(<AiProPanel patientName="" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await act(async () => { fireEvent.press(u.getByTestId("aipro-ornek-sec")); });
  await act(async () => { await Promise.resolve(); });
  const oge = u.queryByLabelText(/Örnek-7/);
  expect(oge).not.toBeNull();
  await act(async () => { fireEvent.press(oge!); });
  expect(u.queryByLabelText(/Örnek-7/)).toBeNull();
  expect(u.queryByTestId("aipro-ornek-sec")).not.toBeNull();
});

it("KARŞIT UX-036: örnek seçiliyken satır YOK ve soru yok; kedi ekranında satır YOK", async () => {
  const u = await ciz(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  expect(u.queryByTestId("aipro-ornek-adimi")).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  expect(mockConfirm).not.toHaveBeenCalled();
  u.unmount();
  const k = await ciz(<AiProPanel patientName="" />);
  expect(k.queryByTestId("aipro-ornek-adimi")).toBeNull();
});

it("KRİTİK GK6 YENİ-10: iki düğmenin satırı kutudan geniş olamaz; sığmayan 'Örneksiz devam et' alta iner (320 px'te ekrandan taşıyordu)", async () => {
  const u = await ciz(<AiProPanel patientName="" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  type Dugum = { props: { style?: unknown }; parent: Dugum | null };
  let row: Dugum | null = u.getByTestId("aipro-orneksiz-devam") as unknown as Dugum;
  const style = (n: Dugum) => (StyleSheet.flatten(n.props.style as never) ?? {}) as { flexWrap?: string; maxWidth?: string };
  while (row && style(row).flexWrap !== "wrap") row = row.parent;
  expect(style(row!).maxWidth).toBe("100%");
});
