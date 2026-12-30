// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sekmesi = PEMF / DEMA Studio (TELEFON, WebView): sayfa boyunu bildirir, uygulamanın sayfası kaydırır; parmak 3B
 * sahneyi döndürürken yalnız o süre WebView kaydırmayı alır; bölüm değişince sayfa başa döner; yanıt eski çerçeveden istenmişse gitmez.
 */
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
const mockView: { props: Record<string, any>; sent: string[] } = { props: {}, sent: [] };
jest.mock("react-native-webview", () => {
  const R = jest.requireActual("react");
  class WebView extends R.Component<Record<string, unknown>> {
    postMessage(m: string) {
      mockView.sent.push(m);
    }
    render() {
      mockView.props = this.props;
      return null;
    }
  }
  return { WebView };
});
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "" } }));
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: (...a: unknown[]) => mockGet(...a) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { stm: "online", coils: [] }, wsConnected: true, alanAbone: jest.fn() }) }));
const mockScroll = jest.fn();
jest.mock("@/context/ScrollToContext", () => ({ ...jest.requireActual("@/context/ScrollToContext"), useScrollTo: () => mockScroll }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";
import { PAGE_START } from "@/context/ScrollToContext";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const say = (message: object) => act(async () => mockView.props.onMessage({ nativeEvent: { data: JSON.stringify(message) } }));
const HELLO = { tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["sensor"] };
const replies = () => mockView.sent.map((m) => JSON.parse(m)).filter((m) => m.tur === "pemf.studio.yanit");

beforeEach(() => {
  jest.clearAllMocks();
  mockView.sent.length = 0;
  mockGet.mockResolvedValue(null);
});

async function open() {
  const u = render(<DemaSimulatorScreen />);
  act(() => mockView.props.onLoadEnd());
  await say(HELLO);
  return u;
}

it("KRİTİK: el sıkışmadan önce gelen istek iş yaptırmaz", async () => {
  const u = render(<DemaSimulatorScreen />);
  act(() => mockView.props.onLoadEnd());
  const status = { tur: "pemf.studio.elmer", no: 1, is: "durum" };
  const asked = () => mockGet.mock.calls.filter(([path]) => String(path).startsWith("/simulation/")).length;
  await say(status);
  expect([asked(), replies().length]).toEqual([0, 0]);
  await say(HELLO);
  await say(status);
  expect([asked(), replies().length]).toEqual([1, 1]);
  u.unmount();
});

it("sayfa boyu uygulanır, bölüm değişince başa döner; ölçüm betiği Studio'ya enjekte edilmez", async () => {
  const u = await open();
  const height = () => StyleSheet.flatten(u.getByTestId("simulasyon-cerceve").props.style).height;
  await say({ tur: "pemf.studio.sayfa", yukseklik: 3100 });
  expect(height()).toBe(3100);
  expect(mockScroll).not.toHaveBeenCalled();
  await say({ tur: "pemf.studio.sayfa", yukseklik: 1400, basa: true });
  expect(height()).toBe(1400);
  expect(mockScroll.mock.calls).toEqual([[PAGE_START]]);
  expect(mockView.props.injectedJavaScript).toBeUndefined();
  u.unmount();
});

it("KRİTİK: WebView kaydırmayı yalnız parmak sahneyi döndürürken alır", async () => {
  const u = await open();
  expect(mockView.props.nestedScrollEnabled).toBe(false);
  await say({ tur: "pemf.studio.dokunus", tut: true });
  expect(mockView.props.nestedScrollEnabled).toBe(true);
  await say({ tur: "pemf.studio.dokunus", tut: false });
  expect(mockView.props.nestedScrollEnabled).toBe(false);
  u.unmount();
});

it("yanıt isteyen çerçeveye gider; yanıt gelmeden sayfa yenilendiyse yenisine gitmez", async () => {
  const u = await open();
  let answer: (v: unknown) => void = () => {};
  mockGet.mockImplementation((path: string) => (path.startsWith("/simulation/") ? new Promise((ok) => (answer = ok)) : Promise.resolve(null)));
  await say({ tur: "pemf.studio.elmer", no: 1, is: "durum" });
  await act(async () => answer({ durum: "hazir" }));
  expect(replies()).toEqual([{ tur: "pemf.studio.yanit", no: 1, tamam: true, veri: { durum: "hazir" } }]);
  await say({ tur: "pemf.studio.elmer", no: 2, is: "durum" });
  act(() => mockView.props.onError());
  await act(async () => fireEvent.press(u.getByLabelText(T("dema.yenidenYukleEtiketi"))));
  act(() => mockView.props.onLoadEnd());
  await say(HELLO);
  await act(async () => answer({ durum: "hazir" }));
  expect(replies()).toHaveLength(1);
  u.unmount();
});
