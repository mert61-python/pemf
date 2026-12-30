// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98) · Y812 — Simülasyon sekmesinde ikiz paketi (MOBİL WebView): paket varsa görünüm seçimi çıkar; "Dijital ikiz" seçilince
 * WebView ikiz adresini (`/ikiz/index.html?dil=`) yükler, v2 `hazir` → ikiz yayınına abonelik, sayfanın bildirdiği boy uygulanır; paket
 * yoksa seçim yok, Studio adresi.
 */
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
const mockWV: { props: Record<string, any> | null; gonderilen: string[] } = { props: null, gonderilen: [] };
jest.mock("react-native-webview", () => {
  const R = jest.requireActual("react");
  class WebView extends R.Component<Record<string, unknown>> {
    postMessage(m: string) {
      mockWV.gonderilen.push(m);
    }
    render() {
      mockWV.props = this.props;
      return null;
    }
  }
  return { WebView };
});
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "" } }));
const mockKesif = jest.fn();
jest.mock("@/services/twinBridge", () => ({
  ...jest.requireActual("@/services/twinBridge"),
  ikizPaketiVarMi: (...a: unknown[]) => mockKesif(...a),
}));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: jest.fn(async () => null) }));
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import i18n from "i18next";
import { DemaSimulatorScreen, ikizKesifOnbellegi } from "@/screens/DemaSimulatorScreen";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);

it("DI2: mobil — paket varsa ikiz seçilir: ikiz adresi + v2 abonelik + ölçülen boy; yoksa Studio adresi", async () => {
  jest.useFakeTimers();
  try {
    Object.assign(mockCtx, { snapshot: { stm: "online", coils: [] }, wsConnected: true, alanHaritasi: null, alanAbone: jest.fn(),
                             ikizAbone: jest.fn(), ikizDinle: jest.fn(() => () => undefined) });
    ikizKesifOnbellegi.clear();
    mockKesif.mockResolvedValue(true);
    const u = render(<DemaSimulatorScreen />);
    await act(async () => {});
    expect(mockWV.props!.source.uri).toMatch(/\/simulator\/index\.html\?yerel=1&dil=/); // açılışta Studio
    await act(async () => fireEvent.press(u.getByRole("tab", { name: T("dema.ikizBaslik") })));
    expect(mockWV.props!.source.uri).toMatch(/^http:\/\/192\.168\.1\.5:8000\/ikiz\/index\.html\?dil=/);
    act(() => mockWV.props!.onLoadEnd());
    await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.ikiz.hazir","surum":2,"yetenekler":["sensor"]}' } }));
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    const boy = () => StyleSheet.flatten(u.getByTestId("simulasyon-cerceve").props.style).height;
    const once = boy();
    act(() => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.studio.sayfa","yukseklik":2222}' } })); // Studio iletisi ikizden kabul edilmez
    for (const veri of ["abc", "200", "20000"]) act(() => mockWV.props!.onMessage({ nativeEvent: { data: veri } }));
    expect(boy()).toBe(once);
    act(() => mockWV.props!.onMessage({ nativeEvent: { data: "1840" } }));
    expect(boy()).toBe(1840);
    u.unmount();
    ikizKesifOnbellegi.clear();
    mockKesif.mockResolvedValue(false);
    const u2 = render(<DemaSimulatorScreen />);
    await act(async () => {});
    expect(mockWV.props!.source.uri).toMatch(/\/simulator\/index\.html\?yerel=1&dil=/);
    expect(u2.queryAllByRole("tab")).toHaveLength(0);
    u2.unmount();
  } finally {
    jest.useRealTimers();
  }
});
