// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98) — Simülasyon sekmesi ikiz paketi seçimi (MOBİL WebView): paket varsa WebView ikiz adresini (`/ikiz/index.html?dil=`) yükler,
 * v2 `hazir` → ikiz yayınına abonelik; yoksa DEMA adresi (değişmedi).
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
jest.mock("@/services/ikizKoprusu", () => ({
  ...jest.requireActual("@/services/ikizKoprusu"),
  ikizPaketiVarMi: (...a: unknown[]) => mockKesif(...a),
}));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: jest.fn(async () => null) }));
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { DemaSimulatorScreen, ikizKesifOnbellegi } from "@/screens/DemaSimulatorScreen";

it("DI2: mobil — paket varsa ikiz adresi + v2 abonelik, yoksa DEMA adresi", async () => {
  jest.useFakeTimers();
  try {
    Object.assign(mockCtx, { snapshot: { stm: "online", coils: [] }, wsConnected: true, alanHaritasi: null, alanAbone: jest.fn(),
                             ikizAbone: jest.fn(), ikizDinle: jest.fn(() => () => undefined) });
    ikizKesifOnbellegi.clear();
    mockKesif.mockResolvedValue(true);
    const u = render(<DemaSimulatorScreen />);
    await act(async () => {});
    expect(mockWV.props!.source.uri).toMatch(/^http:\/\/192\.168\.1\.5:8000\/ikiz\/index\.html\?dil=/);
    act(() => mockWV.props!.onLoadEnd());
    await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.ikiz.hazir","surum":2,"yetenekler":["sensor"]}' } }));
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
    u.unmount();
    ikizKesifOnbellegi.clear();
    mockKesif.mockResolvedValue(false);
    const u2 = render(<DemaSimulatorScreen />);
    await act(async () => {});
    expect(mockWV.props!.source.uri).toMatch(/\/simulator\/index\.html\?dil=/);
    u2.unmount();
  } finally {
    jest.useRealTimers();
  }
});
