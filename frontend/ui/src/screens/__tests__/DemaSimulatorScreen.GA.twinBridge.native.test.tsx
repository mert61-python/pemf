// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) A4 · Y812 — Simülasyon sekmesi köprüsü (MOBİL WebView): Studio `pemf.ikiz.hazir` deyince `WebView.postMessage` ile
 * `pemf.ikiz.durum` (2 Hz); el sıkışmadan önce ileti yok; sunucunun alan haritası istenmez; tanınmayan ileti yok sayılır.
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
const mockCtx: { snapshot: unknown; alanHaritasi: unknown; alanAbone: jest.Mock } = { snapshot: {}, alanHaritasi: null, alanAbone: jest.fn() };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";

it("GA · Y812: mobil WebView — el sıkışmadan sonra 2 Hz durum, alan haritası aboneliği yok", () => {
  jest.useFakeTimers();
  try {
    mockCtx.snapshot = { stm: "online", coils: [] };
    const u = render(<DemaSimulatorScreen />);
    act(() => mockWV.props!.onLoadStart());
    act(() => mockWV.props!.onLoadEnd());
    act(() => jest.advanceTimersByTime(1500));
    act(() => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.ikiz.komut"}' } }));
    expect(mockWV.gonderilen).toEqual([]);
    act(() => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.ikiz.hazir","surum":1}' } }));
    act(() => jest.advanceTimersByTime(1000));
    expect(mockWV.gonderilen.map((m) => JSON.parse(m).tur)).toEqual(["pemf.ikiz.durum", "pemf.ikiz.durum", "pemf.ikiz.durum"]);
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    u.unmount();
  } finally {
    jest.useRealTimers();
  }
});
