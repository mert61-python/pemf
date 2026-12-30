// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) A4 · Y812 — Simülasyon sekmesi köprüsü (WEB iframe): sekme hocanın Studio'sunu YALITILMIŞ çerçevede açar. Çerçeve yüklenip
 * `pemf.ikiz.hazir` demeden ileti yok; el sıkışma yalnız O çerçeve + "null" köken; durum yalnız aktarılan porttan; sunucunun alan haritası
 * İSTENMEZ (sayfa kendi hesabını çizer); yeniden yükleme köprüyü sıfırlar; ekrandan çıkınca dinleyici sökülür.
 * Mobil WebView yolu: `DemaSimulatorScreen.GA.twinBridge.native.test.tsx`; iş istekleri: `DemaSimulatorScreen.Y812.studio.web.test.tsx`.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "" } }));
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";
import { READY, simulatorFrame } from "@/screens/__tests__/simulatorFrame";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };

describe("GA · Y812 Simülasyon köprüsü — web", () => {
  let f: ReturnType<typeof simulatorFrame>;
  beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(mockCtx, { snapshot: { stm: "online", coils: [] }, wsConnected: true, alanHaritasi: null, alanAbone: jest.fn(),
                             ikizAbone: jest.fn(), ikizDinle: jest.fn(() => () => undefined) });
    f = simulatorFrame();
  });
  afterEach(async () => {
    jest.useRealTimers();
    __bayrakTestiAyarla(null);
    await act(async () => dilSec("tr", depo));
    f.restore();
  });

  it("yüklenmeden ve el sıkışmadan ileti yok; hazir yalnız o çerçeve + 'null' köken; durum porttan; yeni çerçeve (dil değişti) sıfırlar", async () => {
    const u = render(<DemaSimulatorScreen />, f.renderOptions);
    act(() => f.frame(u).props.onLoad());
    act(() => jest.advanceTimersByTime(1500));
    expect(f.last().postMessage).not.toHaveBeenCalled();
    expect(f.listenerCount()).toBe(1);
    await f.fromFrame(READY, {}); // BAŞKA çerçeve
    await f.fromFrame(READY, null);
    await f.fromFrame(READY, f.last(), "http://192.168.1.5:8000"); // yalıtılmış sayfanın kökeni "null" olmalı
    await f.fromFrame('{"tur":"pemf.ikiz.komut"}');
    expect(f.channels).toHaveLength(0);
    await f.fromFrame(READY);
    expect(f.last().postMessage.mock.calls).toEqual([[JSON.stringify({ tur: "pemf.ikiz.kanal", surum: 2 }), "*", [f.channels[0].port2]]]);
    act(() => jest.advanceTimersByTime(1000));
    const port = f.port();
    expect(f.sent(port).map((m) => m.tur)).toEqual(["pemf.ikiz.durum", "pemf.ikiz.durum", "pemf.ikiz.durum"]);
    expect(f.last().postMessage).toHaveBeenCalledTimes(1);
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]); // ölçülen tepe akımı bu yayından gelir
    __bayrakTestiAyarla(true);
    await act(async () => dilSec("en", depo));
    expect(f.frames).toHaveLength(2);
    expect(port.close).toHaveBeenCalled();
    expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]); // yeni çerçeve kendi el sıkışmasını bekler
    const before = port.postMessage.mock.calls.length;
    act(() => jest.advanceTimersByTime(1500));
    expect(port.postMessage.mock.calls.length).toBe(before);
    u.unmount();
    expect(f.listenerCount()).toBe(0);
  });

  it("sayfa hazir'ı ÇERÇEVE YÜKLENMEDEN gönderir (betiği load'dan önce koşar) → yüklenince durum gider; alan haritası İSTENMEZ", async () => {
    const u = render(<DemaSimulatorScreen />, f.renderOptions);
    await f.fromFrame(READY);
    expect(f.port().postMessage).not.toHaveBeenCalled();
    act(() => f.frame(u).props.onLoad());
    mockCtx.alanHaritasi = { surum: 1, durum: "sifir", zaman: 1, modelTahmini: true };
    u.rerender(<DemaSimulatorScreen />);
    act(() => jest.advanceTimersByTime(500));
    expect(new Set(f.sent(f.port()).map((m) => m.tur))).toEqual(new Set(["pemf.ikiz.durum"]));
    expect(mockCtx.alanAbone).not.toHaveBeenCalled();
    u.unmount();
  });

  it("çerçeve penceresi yoksa (sökülmüş) ileti kabul edilmez", async () => {
    const u = render(<DemaSimulatorScreen />, { createNodeMock: () => ({ contentWindow: null }) });
    act(() => f.frame(u).props.onLoad());
    await f.fromFrame(READY, null);
    expect(f.channels).toHaveLength(0);
    u.unmount();
  });
});
