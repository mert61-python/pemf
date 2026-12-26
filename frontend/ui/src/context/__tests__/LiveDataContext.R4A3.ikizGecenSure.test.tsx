/**
 * R4-A.3 (2.4.1 R4 mercek A · istem 120 R2) — ikize giden `pemf.ikiz.durum.seans.gecenSn` SUNUCU değerinden.
 * KUSUR: geçen süre `istemci Date.now() − sunucu baslangicEpoch` (cihazın duvar saati) idi → ikiz ekranı LAN'daki telefon / tabletten
 * açılırsa ve o saat cihazdan farklıysa (ör. 2 dk geri) her iletide 120 sn kayık (0 / seans süresiyle kırpılır).
 * SÖZLEŞME: sunucunun KENDİ monotonik saatiyle hesapladığı `elapsedSec` + `activeTreatment`in GELDİĞİ andan bu yana İSTEMCİ saatiyle geçen
 * süre (iki istemci okuması — istemci ↔ cihaz saat farkı sadeleşir). Geliş anı `LiveDataContext` her kaynağında damgalanır (WS tam anlık
 * görüntü, `session_control`, `session_update` / `session_tick`, HTTP yedek yoklaması). GEÇ GELEN VERİ: yeni `activeTreatment` gelince yeni
 * taban ondan. Gerçek bağlam + gerçek `durumIletisi`; sahte yalnız WS / HTTP.
 */
const mockGet = jest.fn(async (_p: string, fb: unknown) => fb);
jest.mock("@/services/apiClient", () => ({
  apiGet: (p: string, fb: unknown) => mockGet(p, fb),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api", websocketUrl: "ws://192.168.1.5:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));

const mockWs: { onMessage?: (m: unknown) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, _s: unknown, _r: unknown, kontrol: { gonder?: unknown }) => {
    mockWs.onMessage = onMessage;
    kontrol.gonder = jest.fn(() => true);
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { durumIletisi } from "@/services/ikizKoprusu";

let anlik: unknown = null;
function Probe() {
  anlik = useLiveData().snapshot;
  return null;
}

const T0 = Date.UTC(2026, 11, 18, 10, 0, 0); // istemci saati
const CIHAZ_ILERI_SN = 120; // cihazın duvar saati istemciden 2 dk İLERİ (baslangicEpoch cihaz saatinde)
const tedavi = (elapsedSec: number, durationSec = 1200) => ({
  isActive: true,
  mode: "Manuel",
  durationSec,
  elapsedSec,
  baslangicEpoch: T0 / 1000 + CIHAZ_ILERI_SN - elapsedSec,
});
const gecen = (zamanMs: number) => (durumIletisi(anlik, zamanMs / 1000).seans as { gecenSn: number } | null)?.gecenSn;

async function kur() {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
  const u = render(
    <LiveDataProvider>
      <Probe />
    </LiveDataProvider>,
  );
  await act(async () => {});
  return u;
}

afterEach(() => {
  jest.useRealTimers();
  mockGet.mockImplementation(async (_p: string, fb: unknown) => fb);
});

it.each(["session_update", "session_tick", "session_control"])(
  "KRİTİK %s: geçen süre = sunucu elapsedSec + gelişten bu yana İSTEMCİ süresi (cihaz saati 2 dk kayık olsa da)",
  async (tur) => {
    const u = await kur();
    act(() => mockWs.onMessage!({ type: tur, data: tedavi(100) }));
    expect(gecen(T0)).toBe(100);
    expect(gecen(T0 + 30_000)).toBe(130); // eskiden 10:00:30 − (cihaz 10:02:00 − 100 sn) = 10 sn
    u.unmount();
  },
);

it("KRİTİK GEÇ GELEN VERİ: yeni activeTreatment gelince taban YENİ değerden (eski gelişten değil); tam anlık görüntü yolu da damgalanır", async () => {
  const u = await kur();
  act(() => mockWs.onMessage!({ type: "snapshot", data: { stm: "online", coils: [], notifications: [], activeTreatment: tedavi(10) } }));
  expect(gecen(T0 + 5_000)).toBe(15);
  act(() => jest.setSystemTime(T0 + 60_000));
  act(() => mockWs.onMessage!({ type: "session_update", data: tedavi(500) })); // sunucu bu arada 500'e (ör. duraklatma / yeniden kurulum)
  expect(gecen(T0 + 61_000)).toBe(501);
  expect(gecen(T0 + 10_000_000)).toBe(1200); // seans süresini aşmaz
  u.unmount();
});

it("KRİTİK: HTTP yedek yoklamasıyla gelen activeTreatment da damgalanır", async () => {
  mockGet.mockImplementation(async (p: string, fb: unknown) =>
    p === "/dashboard-snapshot" ? { stm: "online", coils: [], notifications: [], activeTreatment: tedavi(40) } : fb,
  );
  const u = await kur();
  expect((anlik as { activeTreatment?: { elapsedSec?: number } }).activeTreatment?.elapsedSec).toBe(40);
  expect(gecen(T0 + 20_000)).toBe(60);
  u.unmount();
});

it("KARŞIT: istemci saati geri giderse geçen süre gelişteki değerin altına inmez; seans yoksa null", async () => {
  const u = await kur();
  act(() => mockWs.onMessage!({ type: "session_update", data: tedavi(100) }));
  expect(gecen(T0 - 50_000)).toBe(100);
  act(() => mockWs.onMessage!({ type: "session_update", data: { isActive: false, mode: "Manuel", elapsedSec: 0 } }));
  expect(durumIletisi(anlik, T0 / 1000).seans).toBeNull();
  // activeTreatment'sız tam anlık görüntü (eski / kısmi sunucu) damgalamada çökmez
  act(() => mockWs.onMessage!({ type: "snapshot", data: { stm: "online", coils: [], notifications: [] } }));
  expect(durumIletisi(anlik, T0 / 1000).seans).toBeNull();
  u.unmount();
});
