// Author: mertaygn, cglrgrkn
/**
 * `liveState()` — gerçek `LiveDataProvider`'ın O ANKİ hâli, React dışından. "Ulaşılamıyor" yalnız kanıtla söylenir: canlı bağlantı kapalı VE az önceki
 * yoklama yanıtsız. Bağlantı gelince, veri gelince ya da yoklama eskiyince (telefon uykudaydı) yeniden "bilinmiyor" olur.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null) }));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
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

import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { liveState, setLiveStateReader } from "@/services/liveState";

const { apiGet } = jest.requireMock("@/services/apiClient") as { apiGet: jest.Mock };
const { serviceConfig } = jest.requireMock("@/services/config") as { serviceConfig: { apiBaseUrl: string } };
let ctx: ReturnType<typeof useLiveData>;
function Probe() {
  ctx = useLiveData();
  return null;
}
const ANLIK = { stm: "online", notifications: [], activeTreatment: { isActive: false }, coils: [], kartGuncelleme: { durum: "guncelleniyor" } };
let saat = 1_000_000;
const sn = (n: number) => { saat += n * 1000; };
const yokla = () => act(async () => { await ctx.refresh(); });
const soket = (acik: boolean) => act(async () => { mockWs.onState?.(acik); });

beforeEach(() => {
  saat = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => saat);
  apiGet.mockReset().mockResolvedValue(null);
  serviceConfig.apiBaseUrl = "http://192.168.1.5:8000/api";
});
afterEach(() => jest.restoreAllMocks());

it("bağlıyken bağlı; kopunca yoklama yanıtsız kalana dek bilinmiyor, sonra ulaşılamıyor; yanıt gelince yine değil; sökülünce kayıt silinir", async () => {
  expect(liveState()).toBeNull();
  const u = render(<LiveDataProvider><Probe /></LiveDataProvider>);
  await act(async () => { await Promise.resolve(); });
  await soket(true);
  await act(async () => { mockWs.onMessage?.({ type: "snapshot", data: ANLIK }); });
  expect(liveState()).toMatchObject({ connected: true, unreachable: false, snapshot: { kartGuncelleme: { durum: "guncelleniyor" } } });

  sn(1);
  await soket(false);
  expect(liveState()).toMatchObject({ connected: false, unreachable: false });
  sn(16);
  await yokla();
  expect(liveState()!.unreachable).toBe(true);
  sn(26); // yoklama eskidi: telefon uykudaydı
  expect(liveState()!.unreachable).toBe(false);

  await yokla();
  expect(liveState()!.unreachable).toBe(true);
  sn(1);
  apiGet.mockResolvedValue(ANLIK);
  await yokla();
  expect(liveState()!.unreachable).toBe(false);

  sn(1);
  apiGet.mockResolvedValue(null);
  await yokla();
  expect(liveState()!.unreachable).toBe(true);
  await soket(true); // bağlantı geri geldi, ilk veri daha yok
  expect(liveState()).toMatchObject({ connected: true, unreachable: false });
  u.unmount();
  expect(liveState()).toBeNull();
});

it("başka cihaza geçilirken düşen yoklama yeni cihazı 'ulaşılamıyor' yapmaz", async () => {
  const u = render(<LiveDataProvider><Probe /></LiveDataProvider>);
  await act(async () => { await Promise.resolve(); });
  await act(async () => { mockWs.onMessage?.({ type: "snapshot", data: ANLIK }); });
  sn(1);
  apiGet.mockImplementation(async () => {
    serviceConfig.apiBaseUrl = "http://192.168.1.9:8000/api";
    return null;
  });
  await yokla();
  expect(liveState()!.unreachable).toBe(false);
  u.unmount();
});

it("eski kaydın silinmesi yeni kayda dokunmaz", () => {
  const eski = setLiveStateReader(() => ({ connected: false }) as never);
  const yeni = setLiveStateReader(() => ({ connected: true }) as never);
  eski();
  expect(liveState()).toEqual({ connected: true });
  yeni();
  expect(liveState()).toBeNull();
});
