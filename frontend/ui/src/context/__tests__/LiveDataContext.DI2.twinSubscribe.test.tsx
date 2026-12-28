// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98) — `LiveDataContext` dijital ikiz v2 aboneliği: SAYAÇLI (0 → 1 `ikiz_abone: true`, 1 → 0 `false`); `ikiz_geometri` /
 * `ikiz_sensor` / `ikiz_hedef` YALNIZ dinleyicilere ve yalnız abone varken (React durumuna yazılmaz — telemetri tazeliği de SAYILMAZ);
 * bir dinleyicinin hatası diğerini bozmaz; bırakılan dinleyici ileti almaz; soket her yeniden açıldığında abonelik (varsa) yenilenir.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));

const mockWs: { onMessage?: (m: unknown) => void; kontrol?: { gonder?: unknown; acilinca?: () => void } } = {};
const mockGonder = jest.fn((_i: unknown) => true);
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, _s: unknown, _r: unknown, kontrol: { gonder?: unknown }) => {
    mockWs.onMessage = onMessage;
    kontrol.gonder = mockGonder;
    mockWs.kontrol = kontrol as typeof mockWs.kontrol;
    return () => undefined;
  },
}));

import React from "react";
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData, type IkizDinleyici } from "@/context/LiveDataContext";

let abone: (acik: boolean) => void = () => {};
let dinle: (d: IkizDinleyici) => () => void = () => () => {};
let cizim = 0;
function Probe() {
  const { ikizAbone, ikizDinle, haveRealData } = useLiveData();
  abone = ikizAbone!;
  dinle = ikizDinle!;
  cizim += 1;
  return <Text testID="gercek">{String(haveRealData)}</Text>;
}

it("DI2: sayaçlı abonelik, yalnız dinleyicilere, abone yokken yok sayılır, yeniden açılışta yenilenir", async () => {
  const u = render(
    <LiveDataProvider>
      <Probe />
    </LiveDataProvider>,
  );
  await act(async () => {});
  const a: [string, unknown][] = [];
  const b: [string, unknown][] = [];
  const birakA = dinle((t, v) => a.push([t, v]));
  dinle((t) => {
    b.push([t, null]);
    throw new Error("dinleyici patladı");
  });
  act(() => mockWs.onMessage!({ type: "ikiz_sensor", data: { x: 1 } }));
  expect(a).toEqual([]); // abone yok → yok sayıldı
  act(() => mockWs.kontrol!.acilinca!());
  expect(mockGonder).not.toHaveBeenCalled();
  act(() => abone(true));
  expect(mockGonder.mock.calls).toEqual([[{ type: "ikiz_abone", acik: true }]]);
  act(() => abone(true));
  expect(mockGonder).toHaveBeenCalledTimes(1);
  const onceCizim = cizim;
  act(() => {
    mockWs.onMessage!({ type: "ikiz_geometri", data: { g: 1 } });
    mockWs.onMessage!({ type: "ikiz_sensor", data: { s: 1 } });
    mockWs.onMessage!({ type: "ikiz_hedef", data: { h: 1 } });
  });
  expect(a).toEqual([["ikiz_geometri", { g: 1 }], ["ikiz_sensor", { s: 1 }], ["ikiz_hedef", { h: 1 }]]);
  expect(b.length).toBe(3); // hatası diğerini bozmadı
  expect(cizim).toBe(onceCizim); // React durumu değişmedi (≤ 10 Hz akış yeniden çizim yapmaz)
  expect(u.getByTestId("gercek").props.children).toBe("false"); // telemetri tazeliği SAYILMAZ
  birakA();
  act(() => mockWs.onMessage!({ type: "ikiz_sensor", data: { s: 2 } }));
  expect(a.length).toBe(3);
  act(() => mockWs.kontrol!.acilinca!());
  expect(mockGonder.mock.calls[1]).toEqual([{ type: "ikiz_abone", acik: true }]);
  act(() => abone(false));
  expect(mockGonder).toHaveBeenCalledTimes(2);
  act(() => abone(false));
  expect(mockGonder.mock.calls[2]).toEqual([{ type: "ikiz_abone", acik: false }]);
  act(() => abone(false)); // fazladan çıkış sayacı eksiye düşürmez
  act(() => abone(true));
  expect(mockGonder.mock.calls[3]).toEqual([{ type: "ikiz_abone", acik: true }]);
});
