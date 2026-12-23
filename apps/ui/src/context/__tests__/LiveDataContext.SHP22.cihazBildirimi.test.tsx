// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — LiveDataContext WS `cihaz_bildirimi`: YALNIZ dinleyicilere (zil listesine / okunmamış sayısına YAZILMAZ — zil kendi
 * `notification` iletisiyle gelir); hatalı dinleyici ötekileri bozmaz; bırakılan dinleyici çağrılmaz.
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
const mockWs: { onMessage?: (m: unknown) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void) => {
    mockWs.onMessage = onMessage;
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";

let ctx: ReturnType<typeof useLiveData> | null = null;
function Yakala() {
  ctx = useLiveData();
  return null;
}

it("KRİTİK: cihaz_bildirimi yalnız dinleyicilere; zil / okunmamış DEĞİŞMEZ; hatalı dinleyici ötekini bozmaz; bırakılan çağrılmaz", async () => {
  render(
    <LiveDataProvider>
      <Yakala />
    </LiveDataProvider>,
  );
  await act(async () => undefined);
  const gelen: unknown[] = [];
  const birak = ctx!.cihazBildirimiDinle!((b) => gelen.push(b));
  const birakHatali = ctx!.cihazBildirimiDinle!(() => {
    throw new Error("x");
  });
  const once = { okunmamis: ctx!.unreadCount, zil: (ctx!.snapshot.notifications ?? []).length };
  const veri = { kimlik: "a-1", tur: "BLD-1", kanal: "guvenlik", mesajlar: { tr: "x" }, tekrar: 1 };
  act(() => mockWs.onMessage?.({ type: "cihaz_bildirimi", data: veri }));
  expect(gelen).toEqual([veri]);
  expect(ctx!.unreadCount).toBe(once.okunmamis);
  expect((ctx!.snapshot.notifications ?? []).length).toBe(once.zil);
  // KARŞIT: zil kendi `notification` iletisiyle gelir (okunmamış artar; cihaz dinleyicisi ÇAĞRILMAZ).
  act(() => mockWs.onMessage?.({ type: "notification", data: { id: 9, message: "x", level: "error", timestamp: "t" } }));
  expect(ctx!.unreadCount).toBe(once.okunmamis + 1);
  expect(gelen).toHaveLength(1);
  birak();
  birakHatali();
  act(() => mockWs.onMessage?.({ type: "cihaz_bildirimi", data: veri }));
  expect(gelen).toHaveLength(1);
});
