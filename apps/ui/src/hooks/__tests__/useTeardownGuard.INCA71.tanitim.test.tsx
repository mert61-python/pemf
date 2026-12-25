// Author: mertaygn, cglrgrkn
/**
 * INC-A-71 (2) (Y729 · GUV-1) — tanıtımın ÖRNEK seansı çıkış / profil değişimi kapısını kurmaz; GERÇEK sürüşte kapı AYNEN.
 * KUSUR: kapı görünen (örnek) görüntüyü okuyordu → örnek seans sürerken "Çıkış Yap" gerçek ACİL DURDUR gönderiyor, kart bağlı değilken
 * teyit hiç gelmediği ve örnek kart "bağlı" göründüğü için çıkış her seferinde iptal oluyordu.
 * GERÇEK: LiveDataProvider + tanıtım deposu + kapı. SAHTE: ağ, onay penceresi, ACİL DURDUR gönderimi.
 */
const mockSira: string[] = [];
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn((t: string) => mockSira.push(`uyari:${t}`)),
  platformConfirm: jest.fn(async (t: string) => { mockSira.push(`onay:${t}`); return true; }),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => { mockSira.push("estop"); return { confirmed: false }; }),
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
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";

let guard: ReturnType<typeof useTeardownGuard>;
let canli: ReturnType<typeof useLiveData>;
function Yakala() {
  guard = useTeardownGuard();
  canli = useLiveData();
  return null;
}
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "offline", internet: "online", patient: { name: "", species: "", breed: "", owner: "" },
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
  coils: [], sessions: [], notifications: [], system: {}, ...o,
});
const gonder = (data: unknown) => act(async () => mockWs.onMessage?.({ type: "snapshot", data }));
const cik = async () => {
  let sonuc: boolean | undefined;
  await act(async () => { sonuc = await guard("Çıkış yapmak", { confirmWhenIdle: { title: "Çıkış Yap", body: "genel" } }); });
  return sonuc;
};
const ornekSeans = () =>
  act(() => void tanitimDeposu.yanitla("POST", "/session/start", { duration_minutes: 20, frequency: 50, intensity: 1, mode: "Otomatik", coil_ids: [1, 2] }));

beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(async () => {
  mockSira.length = 0;
  render(<LiveDataProvider><Yakala /></LiveDataProvider>);
  await act(async () => mockWs.onState?.(true));
});
afterEach(() => act(() => tanitimDeposu.kapat("kullanici")));

it("KRİTİK: tanıtımda ÖRNEK seans sürerken ve kart bağlı değilken çıkış yalnız genel onayla yapılır (ACİL DURDUR gönderilmez, iptal olmaz)", async () => {
  await gonder(anlik());
  act(() => void tanitimDeposu.ac(null));
  ornekSeans();
  expect([canli.tanitimAcik, canli.snapshot.activeTreatment.isActive, canli.gercekSnapshot?.stm]).toEqual([true, true, "offline"]);
  expect([await cik(), mockSira]).toEqual([true, ["onay:Çıkış Yap"]]);
});

it("KRİTİK SIRA: örnek seans sürerken GERÇEK seans başlarsa kapı gerçeği görür — ACİL DURDUR ÖNCE gider, teyitsizse çıkılmaz", async () => {
  await gonder(anlik({ stm: "online" }));
  act(() => void tanitimDeposu.ac(null));
  ornekSeans();
  await gonder(anlik({ stm: "online", activeTreatment: { mode: "Otomatik", frequencyHz: 50, intensityMt: 1, remainingMin: 5, elapsedSec: 0, durationSec: 300, isActive: true } }));
  const sonuc = await cik();
  expect([sonuc, mockSira.filter((s) => s === "estop").length, mockSira[1], mockSira.length]).toEqual([false, 1, "estop", 3]);
});
