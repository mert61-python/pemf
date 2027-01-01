// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 göz turu 2 (PC 23, TEL 22) — «Okundu işaretle»den sonra sayfa yenilenince aynı bildirimler rozeti aynı sayıyla geri getiriyordu.
 * GEÇ GELEN VERİ: yeniden açılan sayfada bildirimler ilk canlı veriyle gelir; okunanlar okunmuş, yenisi okunmamış sayılır. SAHTE: ağ, soket, sekme deposu.
 */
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
import { Platform } from "react-native";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";

let v: ReturnType<typeof useLiveData>;
function Reader() { v = useLiveData(); return null; }
const row = (id: number, message: string) => ({ id, message, level: "error", timestamp: "2027-01-01T12:36:00" });
const snapshot = (notifications: unknown[]) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null, coils: [], sessions: [], notifications, system: {},
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
});
const load = async (notifications: unknown[]) => {
  const u = render(<LiveDataProvider><Reader /></LiveDataProvider>);
  await act(async () => mockWs.onState?.(true));
  await act(async () => mockWs.onMessage?.({ type: "snapshot", data: snapshot(notifications) }));
  return u;
};
const real = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
const store = (value: unknown, os: "web" | "android" = "web") => {
  jest.replaceProperty(Platform, "OS", os);
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value });
};
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, d: string) => void m.set(k, d) };
};
afterEach(() => { jest.restoreAllMocks(); if (real) Object.defineProperty(globalThis, "sessionStorage", real); else delete (globalThis as { sessionStorage?: unknown }).sessionStorage; });

it("KRİTİK: okundu → sayfa yenilendi → rozet 0; yenilenince gelen yeni bildirim sayılır", async () => {
  store(memory());
  const u = await load([row(1, "a"), row(2, "b")]);
  expect(v.unreadCount).toBe(2);
  await act(async () => v.markAllRead());
  u.unmount();
  await load([row(3, "c"), row(1, "a"), row(2, "b")]);
  expect(v.unreadCount).toBe(1);
});

it("KARŞIT: telefon uygulamasında depoya bakılmaz (oradaki depo bütün ekranların ortağıdır)", async () => {
  store(memory(), "android");
  const u = await load([row(1, "a")]);
  await act(async () => v.markAllRead());
  expect(v.unreadCount).toBe(0);
  u.unmount();
  await load([row(1, "a")]);
  expect(v.unreadCount).toBe(1);
});

it.each([
  ["depo yok", undefined],
  ["depo kapalı", { getItem: () => { throw new Error("kapalı"); }, setItem: () => { throw new Error("kapalı"); } }],
  ["depodaki metin bozuk", { getItem: () => "{", setItem: () => undefined }],
])("KARŞIT (%s): okundu bu sayfada çalışır, çökme yok", async (_ad, depo) => {
  store(depo);
  await load([row(1, "a")]);
  await act(async () => v.markAllRead());
  expect(v.unreadCount).toBe(0);
});
