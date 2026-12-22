// Author: mertaygn, cglrgrkn
/**
 * UX-101 (bağlam kolu · istem 136 G5-K) — bağlantı kopunca Ana Ekran / Kontrol "son bilinen HH:MM" diyebilsin: sağlayıcı SON GERÇEK verinin
 * zamanını (`sonVeriZamani`) dışarı verir. Önce ref içindeydi ve yalnız `telemetryStale` hesabında kullanılıyordu.
 * SÖZLEŞME: gerçek veri gelmeden null; anlık görüntü / telemetri gelince o anın zamanı; bağlantı kopunca DEĞER KALIR (son bilinen);
 * yeniden bağlanıp yeni veri gelince güncellenir. Aparat KP3-LiveDataContext-kollari ile aynı (gerçek sağlayıcı, sahte soket).
 */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
const mockKesif = jest.fn(async (..._a: unknown[]): Promise<unknown> => null);
jest.mock("@/services/discovery", () => ({ discoverBackend: (...a: unknown[]) => mockKesif(...a) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void; yenidenKesif?: () => void; kurulum: number } = { kurulum: 0 };
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any, yenidenKesif: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    mockWs.yenidenKesif = yenidenKesif;
    mockWs.kurulum += 1;
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";

const { apiGet, apiPost } = jest.requireMock("@/services/apiClient") as { apiGet: jest.Mock; apiPost: jest.Mock };
const { serviceConfig } = jest.requireMock("@/services/config") as { serviceConfig: { websocketUrl: string } };

let ctx: ReturnType<typeof useLiveData>;
function Probe() {
  ctx = useLiveData();
  return null;
}
const ilet = async (m: unknown) => { await act(async () => { mockWs.onMessage?.(m); }); };
async function kur() {
  render(<LiveDataProvider><Probe /></LiveDataProvider>);
  await act(async () => { await Promise.resolve(); });
  await act(async () => { await Promise.resolve(); });
  await act(async () => { mockWs.onState?.(true); });
}
const bobin = (id: number, running = false) => ({ id, running, connected: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0,
  ambientTemp: 0, currentA: 0, measuredFields: [] });
const ANLIK = {
  gateway: "online", mqtt: "online", stm: "online", notifications: [], system: {},
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i)),
};

let saat = 1_000_000;
beforeEach(() => {
  saat = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => saat);
  mockWs.kurulum = 0;
  mockKesif.mockReset();
  mockKesif.mockResolvedValue(null);
  apiGet.mockClear();
  apiPost.mockClear();
  serviceConfig.websocketUrl = "ws://192.168.1.5:8000/ws";
});
afterEach(() => jest.restoreAllMocks());

describe("UX-101 — son gerçek verinin zamanı", () => {
  it("KRİTİK: veri gelmeden null; anlık görüntüyle o anın zamanı; bağlantı kopunca KALIR; yeni veriyle güncellenir", async () => {
    await kur();
    expect(ctx.sonVeriZamani).toBeNull();
    await ilet({ type: "snapshot", data: ANLIK });
    expect(ctx.sonVeriZamani).toBe(1_000_000);
    saat += 60_000;
    await act(async () => { mockWs.onState?.(false); });
    expect(ctx.wsConnected).toBe(false);
    expect(ctx.sonVeriZamani).toBe(1_000_000);
    await act(async () => { mockWs.onState?.(true); });
    await ilet({ type: "snapshot", data: ANLIK });
    expect(ctx.sonVeriZamani).toBe(1_060_000);
  });
});
