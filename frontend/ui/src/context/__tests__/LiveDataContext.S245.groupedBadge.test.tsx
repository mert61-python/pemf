// Author: mertaygn, cglrgrkn
/** 2.4.5 #6 — GEÇ GELEN VERİ: aynı olayın iletileri tek tek ya da açılış verisiyle gelsin, zildeki sayı olay sayısıdır. SAHTE: ağ, soket. */
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:18080/api", websocketUrl: "ws://127.0.0.1:18080/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
const mockWs: { onMessage?: (m: unknown) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, onState: (c: boolean) => void) => {
    Object.assign(mockWs, { onMessage, onState });
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";

let v: ReturnType<typeof useLiveData>;
function Reader() { v = useLiveData(); return null; }
const row = (id: number, message: string, olay?: string) => ({ id, message, level: "error", timestamp: `2026-12-30T10:00:0${id}`, olay });
const snapshot = (notifications: unknown[]) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null, coils: [], sessions: [], notifications, system: {},
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
});
const send = (type: string, data: unknown) => act(async () => mockWs.onMessage?.({ type, data }));

it("KRİTİK SIRA: kablo çekilince gelen üç ileti zilde 1; başka olay 2 yapar; okununca 0; yeniden bağlanınca da 0; temizlenince 0", async () => {
  render(<LiveDataProvider><Reader /></LiveDataProvider>);
  await act(async () => mockWs.onState?.(true));
  await send("snapshot", snapshot([]));
  expect(v.unreadCount).toBe(0);
  for (const n of [row(1, "Kart koptu.", "stm_disconnected"), row(2, "Seans durduruldu.", "stm_disconnected"), row(3, "Durduğu doğrulanamadı.", "stm_disconnected")]) {
    await send("notification", n);
    expect(v.unreadCount).toBe(1);
  }
  expect(v.snapshot.notifications).toHaveLength(3);
  await send("notification", row(4, "Bobin 2 ısındı."));
  expect(v.unreadCount).toBe(2);
  const all = v.snapshot.notifications;
  await act(async () => v.markAllRead());
  expect(v.unreadCount).toBe(0);
  await send("snapshot", snapshot(all.map(({ read: _read, ...n }) => n)));
  expect(v.unreadCount).toBe(0);
  await send("notification", row(5, "Seans durduruldu.", "stm_disconnected"));
  expect(v.unreadCount).toBe(1);
  await act(async () => { await v.clearNotifications(); });
  expect([v.unreadCount, v.snapshot.notifications]).toEqual([0, []]);
});
