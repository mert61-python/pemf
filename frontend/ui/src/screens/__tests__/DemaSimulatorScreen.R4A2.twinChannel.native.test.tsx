/**
 * R4-A.2 (istem 120 R2) — İKİZ KÖPRÜSÜ GEZİNME KİLİDİ (MOBİL WebView). WebView port taşımaz → yerelde: ikize ileti İLK `pemf.ikiz.hazir`dan
 * SONRA; ikiz kökü (`/ikiz/`) dışına ÜST çerçeve gezinmesi ENGELLENİR (`onShouldStartLoadWithRequest` false) + köprü kapanır + eylem
 * söyleyen ileti ("engellendi"). İkiz kökü içi / alt çerçeve gezinmesi izinli. Y812: Studio (paket yok) da aynı kilitle açılır.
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
import i18n from "i18next";
import { DemaSimulatorScreen, ikizKesifOnbellegi } from "@/screens/DemaSimulatorScreen";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const HAZIR = '{"tur":"pemf.ikiz.hazir","surum":2,"yetenekler":["sensor"]}';
const turler = () => mockWV.gonderilen.map((m) => JSON.parse(m).tur);

beforeEach(() => {
  jest.useFakeTimers();
  mockWV.gonderilen.length = 0;
  Object.assign(mockCtx, {
    snapshot: { stm: "online", coils: [] },
    wsConnected: true,
    alanHaritasi: null,
    alanAbone: jest.fn(),
    ikizAbone: jest.fn(),
    ikizDinle: jest.fn(() => () => undefined),
  });
  ikizKesifOnbellegi.clear();
  mockKesif.mockReset().mockResolvedValue(true);
});
afterEach(() => jest.useRealTimers());

async function ikizYuklu() {
  const u = render(<DemaSimulatorScreen />);
  await act(async () => {});
  await act(async () => fireEvent.press(u.getByRole("tab", { name: T("dema.ikizBaslik") })));
  act(() => mockWV.props!.onLoadEnd());
  return u;
}

it("KRİTİK: yerelde ikize ileti İLK hazir'dan SONRA (yüklü + 3 sn boyunca hiçbir şey gitmez)", async () => {
  const u = await ikizYuklu();
  act(() => jest.advanceTimersByTime(3000));
  expect(mockWV.gonderilen).toEqual([]);
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  act(() => jest.advanceTimersByTime(600));
  expect(turler()).toContain("pemf.ikiz.durum");
  expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true]]);
  u.unmount();
});

it("KRİTİK: ikiz görünümünden gelen Studio isteği iş yaptırmaz; aynı istek Studio'dan yanıtlanır", async () => {
  const ask = () => act(async () => mockWV.props!.onMessage({ nativeEvent: { data: '{"tur":"pemf.studio.depo","no":1,"is":"oku"}' } }));
  const u = await ikizYuklu();
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  await ask();
  expect(turler()).not.toContain("pemf.studio.yanit");
  await act(async () => fireEvent.press(u.getByRole("tab", { name: T("dema.gorunumStudio") })));
  act(() => mockWV.props!.onLoadEnd());
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  await ask();
  expect(turler()).toContain("pemf.studio.yanit");
  u.unmount();
});

it("KRİTİK: ikiz kökü DIŞINA üst çerçeve gezinmesi ENGELLENİR, köprü kapanır, ileti 'engellendi' der", async () => {
  const u = await ikizYuklu();
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  let izin: boolean | undefined;
  act(() => {
    izin = mockWV.props!.onShouldStartLoadWithRequest({ url: "https://kotu.example/topla", isTopFrame: true });
  });
  expect(izin).toBe(false);
  expect(u.getByText(T("dema.ikizGezinmeEngellendi"))).toBeTruthy();
  expect(T("dema.ikizGezinmeEngellendi")).not.toBe("dema.ikizGezinmeEngellendi");
  const once = mockWV.gonderilen.length;
  act(() => jest.advanceTimersByTime(2000));
  expect(mockWV.gonderilen.length).toBe(once);
  expect((mockCtx.ikizAbone as jest.Mock).mock.calls).toEqual([[true], [false]]);
  u.unmount();
});

it("KARŞIT: ikiz kökü İÇİ ve alt çerçeve gezinmesi izinli, köprü açık kalır", async () => {
  const u = await ikizYuklu();
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  const izinler: boolean[] = [];
  act(() => {
    izinler.push(mockWV.props!.onShouldStartLoadWithRequest({ url: "http://192.168.1.5:8000/ikiz/index.html?dil=tr", isTopFrame: true }));
    izinler.push(mockWV.props!.onShouldStartLoadWithRequest({ url: "https://baska.example/", isTopFrame: false }));
  });
  expect(izinler).toEqual([true, true]);
  expect(u.queryByText(T("dema.ikizGezinmeEngellendi"))).toBeNull();
  const once = mockWV.gonderilen.length;
  act(() => jest.advanceTimersByTime(1000));
  expect(mockWV.gonderilen.length).toBeGreaterThan(once);
  u.unmount();
});

it("Y812: Studio (paket yok) — ileti İLK hazir'dan sonra; kendi kökü dışına (ikiz kökü dahil) gezinme engellenir, köprü kapanır, 'Yenile' açar", async () => {
  mockKesif.mockResolvedValue(false);
  const u = render(<DemaSimulatorScreen />);
  await act(async () => {});
  expect(mockWV.props!.source.uri).toMatch(/\/simulator\/index\.html\?yerel=1&dil=/);
  act(() => mockWV.props!.onLoadEnd());
  act(() => jest.advanceTimersByTime(1500));
  expect(turler()).toEqual([]);
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  expect(turler()).toEqual(["pemf.ikiz.durum"]);
  const git = (url: string, isTopFrame = true) => {
    let izin: boolean | undefined;
    act(() => {
      izin = mockWV.props!.onShouldStartLoadWithRequest({ url, isTopFrame });
    });
    return izin;
  };
  expect(git("http://192.168.1.5:8000/simulator/index.html?yerel=1&dil=en")).toBe(true);
  expect(git("https://kotu.example/", false)).toBe(true);
  expect(u.queryByText(T("dema.gezinmeEngellendi"))).toBeNull();
  expect(git("http://192.168.1.5:8000/api/patients")).toBe(false);
  expect(u.getByText(T("dema.gezinmeEngellendi"))).toBeTruthy();
  expect(T("dema.gezinmeEngellendi")).not.toBe("dema.gezinmeEngellendi");
  const once = mockWV.gonderilen.length;
  await act(async () => mockWV.props!.onMessage({ nativeEvent: { data: HAZIR } }));
  act(() => jest.advanceTimersByTime(2000));
  expect(mockWV.gonderilen.length).toBe(once);
  await act(async () => fireEvent.press(u.getByLabelText(T("dema.yenidenYukleEtiketi"))));
  expect(u.queryByText(T("dema.gezinmeEngellendi"))).toBeNull();
  u.unmount();
});
