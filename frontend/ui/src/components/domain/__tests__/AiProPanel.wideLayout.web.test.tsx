// Author: mertaygn, cglrgrkn
/**
 * AI Pro'nun geniş yerleşimi (tasarım s. 27, 85, 86): görüntü solda, karar sütunu sağda. Kabin kamerası ve kalibrasyon satırı, görüntü paneli
 * varken onun altlığıdır; yokken (hedef modeli seçilmedi) ortak bir çerçevede durur. Tek sütunda satırlar kendi çerçevesini korur.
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
/** Satırların kendisi değil YERİ sınanır: kart yerine aldığı `cercevesiz` / `ozet` yazar. */
jest.mock("@/components/domain/KabinKamerasiKarti", () => {
  const { Text } = require("react-native");
  return { KabinKamerasiKarti: (p: { cercevesiz?: boolean; ozet?: boolean }) => <Text testID="kamera">{`${!!p.cercevesiz} ${!!p.ozet}`}</Text> };
});
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => {
  const { Text } = require("react-native");
  return { KabinKalibrasyonuKarti: (p: { cercevesiz?: boolean }) => <Text testID="kalibrasyon">{String(!!p.cercevesiz)}</Text> };
});

import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { AiProPanel } from "../AiProPanel";

let pencere: jest.SpyInstance;
const boy = (width: number) => pencere.mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
beforeEach(() => {
  jest.useFakeTimers();
  pencere = jest.spyOn(require("react-native"), "useWindowDimensions");
  boy(1440);
});
afterEach(() => {
  pencere.mockRestore();
  jest.useRealTimers();
});

const kedi = async () => {
  render(<AiProPanel patientName="Tekir" />);
  await act(async () => {});
};
const arastirma = async () => {
  render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
};
/** Satır hangi panelin içinde: görüntü, ortak kabin çerçevesi ya da ikisi de değil. */
const yeri = (id: string) =>
  ["ai-pro-goruntu-paneli", "ai-pro-kabin"].find((p) => { const k = screen.queryByTestId(p); return !!k && !!within(k).queryByTestId(id); }) ?? "kendi çerçevesi";
const props = (id: string) => screen.getByTestId(id).props.children;
const bosAlan = () => StyleSheet.flatten(screen.getByTestId("ai-pro-kamera-kutusu").props.style).minHeight as number;

it("kedi, geniş: kamera satırı görüntü panelinin altlığı (çerçevesiz) ve bir kez; boş alan tek sütundakinden büyük", async () => {
  await kedi();
  expect([yeri("kamera"), props("kamera"), screen.queryAllByTestId("kamera").length]).toEqual(["ai-pro-goruntu-paneli", "true false", 1]);
  const genis = bosAlan();
  screen.unmount();
  boy(700);
  await kedi();
  expect([yeri("kamera"), props("kamera")]).toEqual(["kendi çerçevesi", "false false"]);
  expect(genis).toBeGreaterThan(bosAlan());
});

it("araştırma, geniş: model seçilmeden iki satır ortak çerçevede; seçilince kalibrasyon görüntünün altlığı olur, kamera satırı özete iner", async () => {
  await arastirma();
  expect(screen.queryByTestId("ai-pro-goruntu-paneli")).toBeNull();
  expect([yeri("kamera"), props("kamera"), yeri("kalibrasyon"), props("kalibrasyon")]).toEqual(["ai-pro-kabin", "true false", "ai-pro-kabin", "true"]);
  await act(async () => { fireEvent.press(screen.getByLabelText(/Petri Kuyu/)); });
  expect([yeri("kalibrasyon"), props("kalibrasyon")]).toEqual(["ai-pro-goruntu-paneli", "true"]);
  expect([yeri("kamera"), props("kamera")]).toEqual(["kendi çerçevesi", "false true"]);
});
