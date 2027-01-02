// Author: mertaygn, cglrgrkn
/**
 * 164-D (6) — olay SIRASI: ACİL DURDUR yanıtı ile canlı kart durumu ayrı yollardan gelir. Karar, yanıt geldiği ANDAKİ duruma bakar: durum geç gelirse,
 * güncelleme hemen önce biterse ya da bağlantı koparsa bugünkü uyarı gösterilir. Gerçek sağlayıcı + gerçek durdurma yolu.
 */
const mockPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: (...a: unknown[]) => mockPost(...a),
  authHeaders: () => ({}),
  platformAlert: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://device.local/api", bridgeBaseUrl: "http://device.local/api", websocketUrl: "ws://device.local/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { platformAlert } from "@/services/apiClient";
import { kritikMetin } from "@/i18n/critical";
import { LiveDataProvider } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";

const TITLE = kritikMetin("guvenlik.acilDurdur.teyitsizBaslik");
const OLD = kritikMetin("guvenlik.acilDurdur.teyitsizGovde");
const NEW = kritikMetin("guvenlik.acilDurdur.kartYaziliyorGovde");
const REPLY = { confirmed: false, stmKartYaniti: null, calisiyordu: false, firmwareYakiliyor: true };

const send = (m: unknown) => act(async () => mockWs.onMessage!(m));
const board = (durum: string) => send({ type: "kart_guncelleme", data: { kod: null, durum } });

let answer: (reply: unknown) => Promise<void>;
/** Çubuğu çizdirir (bir bobin çalışırken), sonra basar; yanıt `answer` çağrılana dek gelmez. */
async function press(before?: string) {
  const waiting: ((r: unknown) => void)[] = [];
  mockPost.mockImplementation((p: string) => (p === "/hardware/emergency_stop" ? new Promise((r) => waiting.push(r)) : Promise.resolve(null)));
  (global as { fetch: unknown }).fetch = jest.fn(() => new Promise((r) => waiting.push((reply) => r({ ok: true, status: 200, json: async () => reply }))));
  mockWs.onState = undefined;
  const u = render(<LiveDataProvider><GlobalEmergencyStop /></LiveDataProvider>);
  await waitFor(() => expect(mockWs.onState).toBeDefined());
  await act(async () => mockWs.onState!(true));
  await send({
    type: "snapshot",
    data: { stm: "online", gateway: "online", mqtt: "devre_disi", activeTreatment: { isActive: false, mode: "Sistem Hazır" }, coils: [{ id: 1, connected: true, running: true }], notifications: [] },
  });
  if (before) await board(before);
  await act(async () => { fireEvent.press(u.getByTestId("acil-durdur-cubugu")); });
  expect(waiting).toHaveLength(2);
  answer = (reply) => act(async () => waiting.forEach((r) => r(reply)));
}
const shown = async () => {
  await waitFor(() => expect(platformAlert).toHaveBeenCalledTimes(1));
  const [title, body, opts] = (platformAlert as jest.Mock).mock.calls[0];
  expect(opts).toEqual({ guvenlik: true });
  return [title, body];
};
beforeEach(() => (platformAlert as jest.Mock).mockClear());

it("KRİTİK: kart yazılırken basıldı → yeni gövde", async () => {
  await press("guncelleniyor");
  await answer(REPLY);
  expect(await shown()).toEqual([TITLE, NEW]);
});

it("durum basıştan SONRA, yanıttan ÖNCE geldi → yeni gövde", async () => {
  await press();
  await board("guncelleniyor");
  await answer(REPLY);
  expect(await shown()).toEqual([TITLE, NEW]);
});

it("durum yanıttan SONRA geldi → bugünkü uyarı; sonradan gelen durum ikinci pencere açmaz", async () => {
  await press();
  await answer(REPLY);
  expect(await shown()).toEqual([TITLE, OLD]);
  await board("guncelleniyor");
  expect(platformAlert).toHaveBeenCalledTimes(1);
});

it.each(["uyumlu", "yarim_kaldi", "basarisiz"])("güncelleme yanıttan hemen önce bitti (%s) → bugünkü uyarı", async (durum) => {
  await press("guncelleniyor");
  await board(durum);
  await answer(REPLY);
  expect(await shown()).toEqual([TITLE, OLD]);
});

it("bağlantı yanıt beklenirken koptu → bugünkü uyarı", async () => {
  await press("guncelleniyor");
  await act(async () => mockWs.onState!(false));
  await answer(REPLY);
  expect(await shown()).toEqual([TITLE, OLD]);
});

it("kart STOP'u reddetti → kart reddi uyarısı aynen", async () => {
  await press("guncelleniyor");
  await answer({ ...REPLY, stmKartYaniti: "red" });
  expect(await shown()).toEqual([kritikMetin("guvenlik.acilDurdur.kartRedBaslik"), kritikMetin("guvenlik.acilDurdur.kartRedGovde")]);
});

it("eski sunucu: kart durumu ve «yazılıyor» bilgisi yok → bugünkü uyarı", async () => {
  await press();
  await answer({ confirmed: false, stmKartYaniti: null });
  expect(await shown()).toEqual([TITLE, OLD]);
});
