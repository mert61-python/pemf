// Author: mertaygn, cglrgrkn
/**
 * INC-S-1 (2.4.5 incelemesi) — ikiz paketi varken Studio → Dijital ikiz → Studio geçişi, ikiz sayfası henüz yüklenmemiş / el sıkışmamışken:
 * dönülen Studio çerçevesi YENİ bir belgedir; kendi kanalını almalı ve "başka adrese geçti" uyarısı çıkmamalıdır.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "" } }));
jest.mock("@/services/twinBridge", () => ({ ...jest.requireActual("@/services/twinBridge"), ikizPaketiVarMi: async () => true }));
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: jest.fn(async () => null) }));
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DemaSimulatorScreen, ikizKesifOnbellegi } from "@/screens/DemaSimulatorScreen";
import { READY, simulatorFrame } from "@/screens/__tests__/simulatorFrame";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
let f: ReturnType<typeof simulatorFrame>;
beforeEach(() => {
  jest.useFakeTimers();
  ikizKesifOnbellegi.clear();
  Object.assign(mockCtx, { snapshot: { stm: "online", coils: [] }, wsConnected: true, alanAbone: jest.fn(), ikizAbone: jest.fn(), ikizDinle: jest.fn(() => () => undefined) });
  f = simulatorFrame();
});
afterEach(() => {
  jest.useRealTimers();
  f.restore();
});

/** Studio açık ve canlı; kullanıcı ikize geçer, ikiz `olay`a kadar gelir, kullanıcı Studio'ya döner ve Studio yeniden yüklenir. */
async function thereAndBack(twin: (u: ReturnType<typeof render>) => Promise<void>) {
  const u = render(<DemaSimulatorScreen />, f.renderOptions);
  await act(async () => {});
  await f.fromFrame(READY);
  act(() => f.frame(u).props.onLoad());
  const choose = (key: string) => act(async () => fireEvent.press(u.getByRole("tab", { name: T(key) })));
  await choose("dema.ikizBaslik");
  await twin(u);
  await choose("dema.gorunumStudio");
  const before = f.channels.length;
  await f.fromFrame(READY);
  act(() => f.frame(u).props.onLoad());
  act(() => jest.advanceTimersByTime(1000));
  const result = { newChannel: f.channels.length - before, warned: u.queryByText(T("dema.gezindi")) !== null, live: f.sent(f.port()).filter((m: { tur: string }) => m.tur === "pemf.ikiz.durum").length > 0 };
  u.unmount();
  return result;
}

it("ikiz yüklenmeden dönülürse Studio yeni kanal alır, gezinme uyarısı çıkmaz, canlı veri gider", async () => {
  expect(await thereAndBack(async () => undefined)).toEqual({ newChannel: 1, warned: false, live: true });
});

it("ikiz yüklendi ama el sıkışmadan dönülürse Studio yine yeni kanal alır", async () => {
  expect(await thereAndBack(async (u) => act(() => f.frame(u).props.onLoad()))).toEqual({ newChannel: 1, warned: false, live: true });
});

it("ikiz yüklenip el sıkıştıktan sonra dönüş (bugün çalışan yol)", async () => {
  expect(await thereAndBack(async (u) => {
    await f.fromFrame(READY);
    act(() => f.frame(u).props.onLoad());
  })).toEqual({ newChannel: 1, warned: false, live: true });
});
