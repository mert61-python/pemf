// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (5) (Y729 · VG-3) — tanıtımda bildirim rozeti ve "okundu" GERÇEK bildirimlere dokunmaz. KUSUR: tanıtımda rozet gerçek okunmamış
 * sayısını gösteriyor (liste örnek → boş), "Tümünü okundu say" görülmemiş gerçek uyarıları okunmuş yapıyordu.
 * GERÇEK: LiveDataProvider + tanıtım deposu. SAHTE: ağ, soket.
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
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

let v: ReturnType<typeof useLiveData>;
function Yakala() {
  v = useLiveData();
  return null;
}
const bildirim = (id: string) => ({ id, title: "Uyarı", message: "x", level: "warning", read: false });
const anlik = {
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
  coils: [], sessions: [], notifications: [bildirim("n1"), bildirim("n2")], system: {},
};

beforeAll(() => void tanitimDeposu.seridiBagla());
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("KRİTİK: tanıtımda rozet 0 ve 'okundu' etkisiz; kapanınca gerçek uyarılar OKUNMAMIŞ olarak durur; gerçekte 'okundu' çalışır", async () => {
  render(<LiveDataProvider><Yakala /></LiveDataProvider>);
  await act(async () => mockWs.onState?.(true));
  await act(async () => mockWs.onMessage?.({ type: "snapshot", data: anlik }));
  expect(v.unreadCount).toBe(2);
  act(() => void tanitimDeposu.ac(null));
  const tanitimda = v.unreadCount;
  act(() => v.markAllRead());
  act(() => tanitimDeposu.kapat("kullanici"));
  expect([tanitimda, v.unreadCount, v.snapshot.notifications.map((n) => n.read)]).toEqual([0, 2, [false, false]]);
  act(() => v.markAllRead());
  expect([v.unreadCount, v.snapshot.notifications.map((n) => n.read)]).toEqual([0, [true, true]]);
});
