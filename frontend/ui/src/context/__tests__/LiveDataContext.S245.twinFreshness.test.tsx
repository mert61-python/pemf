// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 İNC S-3 — GERÇEK veri bağlamı + gerçek köprü: yavaş ama sağlam bağlantıda Simülasyon sayfası "canlı değil" diye yanıp sönmez (sayfa
 * 3 sn ileti gelmezse öyle yazar), bağlantı donunca 5 sn içinde gönderim biter. Sahte yalnız soket ve HTTP.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async (_p: string, fb: unknown) => fb), apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb) }));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
const mockWs: { message?: (m: unknown) => void; state?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (message: (m: unknown) => void, state: (c: boolean) => void) => {
    Object.assign(mockWs, { message, state });
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { useTwinBridge } from "@/hooks/useTwinBridge";

const PAGE_SILENCE_MS = 3000; // `dema-simulator/src/live.ts` STALE_MS
const sentAt: number[] = [];
const send = (text: string) => void (JSON.parse(text).tur === "pemf.ikiz.durum" && sentAt.push(Date.now()));
function Page() {
  useTwinBridge(send, []);
  return null;
}
const coil = (id: number) => ({ id, running: true, connected: true, frequencyHz: 50, dutyCycle: 25, phase: 0, measuredFields: [] });
const deliver = () => act(() => [1, 2, 3, 4, 5, 6, 7].forEach((id) => mockWs.message!({ type: "stm_coil_update", coilId: id, data: coil(id) })));
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

async function open() {
  jest.useFakeTimers();
  render(<LiveDataProvider><Page /></LiveDataProvider>);
  await wait(0);
  act(() => mockWs.state!(true));
  act(() => mockWs.message!({ type: "snapshot", data: { stm: "online", notifications: [], system: {}, activeTreatment: { isActive: false }, coils: [1, 2, 3, 4, 5, 6, 7].map(coil) } }));
  sentAt.length = 0;
}
const longestGap = (end: number) => Math.max(...[...sentAt, end].slice(1).map((at, i) => at - sentAt[i]));

afterEach(() => jest.useRealTimers());

it.each([
  ["2 Hz, düzenli", [500]],
  ["yavaş: 1,5 sn'de bir", [1500]],
  ["dalgalı: 0,2 – 4 sn boşluklar", [200, 4000, 300, 2500, 100, 3500]],
])("%s: 60 sn boyunca sayfa hiç «canlı değil» demez", async (_name, gaps) => {
  await open();
  const end = Date.now() + 60_000;
  for (let i = 0; Date.now() < end; i += 1) {
    await wait(gaps[i % gaps.length]);
    deliver();
  }
  expect(longestGap(Date.now())).toBeLessThanOrEqual(1000);
});

it("bağlantı donunca gönderim 5 sn içinde biter: sayfa en geç 8,5 sn'de canlı olmadığını yazar", async () => {
  await open();
  await wait(1000);
  deliver();
  const frozen = Date.now();
  await wait(30_000);
  const last = sentAt[sentAt.length - 1] - frozen;
  expect(last).toBeGreaterThan(4000);
  expect(last + PAGE_SILENCE_MS + 500).toBeLessThanOrEqual(8500);
});
