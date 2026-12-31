// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sekmesi = PEMF / DEMA Studio (WEB): sayfanın istekleri yalnız el sıkışmadan sonra ve yalnız porttan kabul
 * edilir; çerçeveden gelen istek iletisi iş yaptırmaz; Elmer isteği uygulamanın kimliğiyle gider. Seçili hasta kedi değilse uygulama
 * "standart kedi modeli" yazar; hastanın adı, türü ya da numarası sayfaya giden hiçbir iletide yoktur.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", apiToken: "gizli-anahtar" } }));
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ ...jest.requireActual("@/services/apiClient"), apiGet: (...a: unknown[]) => mockGet(...a) }));
const mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
const mockNav: { selectedPatient: object | null } = { selectedPatient: null };
jest.mock("@/context/AppNavContext", () => ({ ...jest.requireActual("@/context/AppNavContext"), useAppNav: () => mockNav }));

import React from "react";
import { StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";
import { DemaSimulatorScreen } from "@/screens/DemaSimulatorScreen";
import { READY, simulatorFrame } from "@/screens/__tests__/simulatorFrame";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const STATUS = { tur: "pemf.studio.elmer", no: 1, is: "durum" };
let f: ReturnType<typeof simulatorFrame>;

beforeEach(() => {
  jest.useFakeTimers();
  mockGet.mockReset().mockResolvedValue({ durum: "yok" });
  mockNav.selectedPatient = null;
  Object.assign(mockLive, {
    snapshot: { stm: "online", coils: [{ id: 1, running: true, frequencyHz: 20, dutyCycle: 40 }], activeTreatment: { isActive: true, mode: "manual", patientName: "Pamuk" } },
    wsConnected: true,
    alanAbone: jest.fn(),
    ikizAbone: jest.fn(),
    ikizDinle: jest.fn(() => () => undefined),
  });
  f = simulatorFrame();
});
afterEach(() => {
  jest.useRealTimers();
  f.restore();
});

const open = async () => {
  const u = render(<DemaSimulatorScreen />, f.renderOptions);
  act(() => f.frame(u).props.onLoad());
  return u;
};
const elmerCalls = () => mockGet.mock.calls.filter(([path]) => String(path).startsWith("/simulation/"));

it("KRİTİK: istek yalnız el sıkışmadan sonra PORTTAN kabul edilir, yanıt aynı porta gider", async () => {
  const u = await open();
  await f.fromFrame(JSON.stringify(STATUS)); // el sıkışmadan, pencereden
  await f.fromFrame(READY);
  await f.fromFrame(JSON.stringify(STATUS)); // el sıkıştı ama pencereden: port taşımayan ileti iş yaptırmaz
  expect(elmerCalls()).toHaveLength(0);
  await f.fromPort(STATUS);
  expect(elmerCalls().map(([path]) => path)).toEqual(["/simulation/elmer"]);
  expect(f.sent(f.port())).toContainEqual({ tur: "pemf.studio.yanit", no: 1, tamam: true, veri: { durum: "yok" } });
  expect(f.last().postMessage).toHaveBeenCalledTimes(1); // pencereye yalnız el sıkışma
  await f.fromPort({ tur: "pemf.ikiz.komut", bobin: 1, duty: 50 });
  await f.fromPort({ tur: "pemf.studio.sayfa", yukseklik: 1500 });
  expect(StyleSheet.flatten(u.getByTestId("simulasyon-cerceve").props.style).height).toBe(1500);
  u.unmount();
});

it("KRİTİK: sayfaya giden iletilerde hasta adı, türü, numarası ve kimlik anahtarı YOK", async () => {
  mockNav.selectedPatient = { id: "H-42", name: "Pamuk", species: "Köpek", owner: "Ayşe" };
  const u = await open();
  await f.fromFrame(READY);
  act(() => jest.advanceTimersByTime(2000));
  await f.fromPort(STATUS);
  const all = JSON.stringify([f.port().postMessage.mock.calls, f.last().postMessage.mock.calls.map((c) => c[0]), f.frame(u).props.src]);
  expect(all).toContain("pemf.ikiz.durum");
  expect(all).not.toMatch(/Pamuk|K[öo]pek|H-42|Ay[şs]e|gizli-anahtar|patient/i);
  u.unmount();
});

it("KRİTİK: sayfa kamera, arşiv, hedef ya da konum istese de yalnız bobin durumu ve sensör gider, alan haritası hiç istenmez", async () => {
  let publish: (kind: string, value: unknown) => void = () => undefined;
  mockLive.ikizDinle = jest.fn((listener: typeof publish) => {
    publish = listener;
    return () => undefined;
  });
  const u = await open();
  await f.fromFrame(JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["geometri", "sensor", "hedef", "arsiv", "kamera"] }));
  act(() => {
    for (const kind of ["ikiz_geometri", "ikiz_hedef", "ikiz_sensor"]) publish(kind, {});
    jest.advanceTimersByTime(3000);
  });
  await act(async () => {});
  const kinds = new Set(f.sent(f.port()).map((message: { tur: string }) => message.tur));
  expect([...kinds].sort()).toEqual(["pemf.ikiz.durum", "pemf.ikiz.sensor"]);
  expect(mockLive.alanAbone).not.toHaveBeenCalled();
  expect(mockGet).not.toHaveBeenCalled();
  u.unmount();
});

it("seçili hasta kedi değilse 'standart kedi modeli' yazar; kedi ya da seçimsizken yazmaz", async () => {
  mockLive.snapshot = { stm: "online", coils: [], activeTreatment: { isActive: false } };
  const note = (species?: string) => {
    mockNav.selectedPatient = species === undefined ? null : { species };
    const u = render(<DemaSimulatorScreen />, f.renderOptions);
    const found = u.queryByText(T("dema.standartKedi")) !== null;
    u.unmount();
    return found;
  };
  expect([note("Köpek"), note("Tavşan"), note("Kedi"), note("cat"), note(""), note()]).toEqual([true, true, false, false, false, false]);
  expect(T("dema.standartKedi")).toMatch(/standart kedi modeli/);
});

it("KRİTİK 2.4.5 #6: seans sürerken satır seansın hastasına bakar, ekranda seçili olana değil; tür sonradan gelince ve seans bitince yeniden hesaplanır", () => {
  const NOTES = ["dema.standartKedi", "dema.standartKediSeans"];
  mockNav.selectedPatient = { name: "Karabaş", species: "Köpek" };
  mockLive.snapshot = { stm: "online", coils: [] };
  const u = render(<DemaSimulatorScreen />, f.renderOptions);
  const step = (activeTreatment: object, patient?: object) => {
    mockLive.snapshot = { stm: "online", coils: [], activeTreatment, patient };
    u.rerender(<DemaSimulatorScreen />);
    return NOTES.filter((key) => u.queryByText(T(key)) !== null);
  };
  expect(u.queryByText(T(NOTES[0]))).toBeTruthy();
  expect(step({ isActive: true, hastaAdi: "Pamuk" }, { name: "Pamuk", species: "Kedi" })).toEqual([]);
  mockNav.selectedPatient = { name: "Pamuk", species: "Kedi" };
  expect(step({ isActive: true, hastaAdi: "Karabaş" }, { name: "Pamuk", species: "Kedi" })).toEqual([]); // hasta özeti daha gelmedi: tür bilinmiyor
  expect(step({ isActive: true, hastaAdi: "Mia" }, { name: "Karabaş", species: "Köpek" })).toEqual([]); // özet önceki hayvanın: onun türü yazılmaz
  expect(step({ isActive: true, hastaAdi: "Karabaş" }, { name: "Karabaş", species: "Köpek" })).toEqual([NOTES[1]]);
  expect(step({ isActive: false }, { name: "Karabaş", species: "Köpek" })).toEqual([]);
  u.unmount();
});
