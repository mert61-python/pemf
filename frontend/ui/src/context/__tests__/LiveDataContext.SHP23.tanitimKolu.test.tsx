// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — LiveDataContext TANITIM KOLU. Tanıtım açıkken ekranlar sahte kartı görür; GÜVENLİK (şart 2): GERÇEK kart sürmeye
 * başlarsa / STM belirsizleşirse / ACİL DURDUR mandalı kurulursa tanıtım AYNI ÇİZİMDE görünmez olur (gerçek görüntü + GERÇEK ACİL DURDUR
 * çubuğu) ve kapanır. Sağlayıcının kendi HTTP yenilemesi tanıtımda da GERÇEK sunucudan okur (`gercek: true`).
 */
const mockApiGet = jest.fn(async (_p: string, fb: unknown, _o?: unknown) => fb);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...(a as [string, unknown, unknown])),
  apiPost: jest.fn(async (_p: string, _b: unknown, fb: unknown) => fb),
  platformAlert: jest.fn(),
  tanitimGecidiKur: jest.fn(),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", websocketUrl: "ws://127.0.0.1:8000/ws", apiToken: "" },
  loadStoredApiToken: jest.fn(async () => undefined),
}));
jest.mock("@/services/discovery", () => ({ discoverBackend: jest.fn(async () => null) }));
jest.mock("@/hooks/useNetworkReachability", () => ({ useNetworkReachability: () => undefined }));
jest.mock("@/hooks/useForegroundReconnect", () => ({ useForegroundReconnect: () => undefined }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "t",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "b",
}));
const mockWs: { onMessage?: (m: unknown) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: (m: unknown) => void, onState: (c: boolean) => void) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { tanitimDeposu, tanitimSaatiniKur } from "@/ogretici/tanitimKarti";

let simdi = 5_000_000;
const bobin = (id: number, running: boolean) => ({
  id, connected: true, running, stm32Driven: true, frequencyHz: running ? 10 : 0, dutyCycle: 25, magneticMt: 0, objectTemp: 0,
  ambientTemp: 0, currentA: 0, measuredFields: [],
});
const gercekAnlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Gerçek Hasta", species: "Köpek", breed: "", owner: "" },
  activeTreatment: { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false },
  coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, false)), sessions: [], notifications: [], system: {}, ...o,
});

/** Her çizimin (tanıtım etkin mi, çalışan bobinler) kaydı — "AYNI çizimde" iddiası ara çizimleri de görür. */
const cizimler: { tanitim: boolean; calisan: string; hasta: string; bagli: boolean }[] = [];
let gercekBagli: boolean | undefined;
function Probe() {
  const v = useLiveData();
  cizimler.push({
    tanitim: v.tanitimAcik === true,
    calisan: v.snapshot.coils.filter((c) => c.running).map((c) => c.id).join(","),
    hasta: v.snapshot.patient?.name ?? "",
    bagli: v.wsConnected,
  });
  gercekBagli = v.gercekWsConnected;
  return (
    <>
      <Text testID="tanitim">{String(v.tanitimAcik)}</Text>
      <Text testID="hasta">{v.snapshot.patient?.name ?? ""}</Text>
      <Text testID="gercekHasta">{v.gercekSnapshot?.patient?.name ?? ""}</Text>
      <Text testID="calisan">{v.snapshot.coils.filter((c) => c.running).map((c) => c.id).join(",")}</Text>
      <Text testID="gecen">{String(v.snapshot.activeTreatment.elapsedSec)}</Text>
      <Text testID="baglanti">{`${v.wsConnected} ${v.connectionQuality} ${v.telemetryStale} ${v.donanimBelirsiz}`}</Text>
    </>
  );
}
const ciz = async () => {
  const u = render(
    <LiveDataProvider>
      <Probe />
      <GlobalEmergencyStop />
    </LiveDataProvider>,
  );
  await waitFor(() => expect(mockWs.onMessage).toBeDefined()); // keşif + soket bağlantısı eşzamansız
  await act(async () => {
    mockWs.onState?.(true);
    mockWs.onMessage?.({ type: "snapshot", data: gercekAnlik() });
  });
  return u;
};
const metin = (u: ReturnType<typeof render>, id: string) => String(u.getByTestId(id).props.children);
const tanitimdaSeansBaslat = async () => {
  await act(async () => {
    tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" });
    tanitimDeposu.yanitla("POST", "/session/start", { patient_name: "Pamuk", mode: "Manuel", frequency: 15, duration_minutes: 10, coil_ids: [2] });
  });
};

/** INC-A-61 (1): depo yalnız TANITIM şeridi takılıyken açılır — bu dosya katmanı çizmez, şeridi elle bağlar. */
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  mockWs.onMessage = undefined;
  mockWs.onState = undefined;
  simdi = 5_000_000;
  tanitimSaatiniKur(() => simdi);
  tanitimDeposu.kapat("kullanici");
  mockApiGet.mockClear();
});
afterAll(() => tanitimSaatiniKur(null));

describe("SHP-23 (1) LiveDataContext tanıtım kolu", () => {
  it("KRİTİK: tanıtım açılınca ekranlar SAHTE kartı görür, gerçek görüntü `gercekSnapshot`'ta kalır; kapanınca gerçek", async () => {
    const u = await ciz();
    expect(metin(u, "tanitim")).toBe("false");
    expect(metin(u, "hasta")).toBe("Gerçek Hasta");
    await tanitimdaSeansBaslat();
    expect(metin(u, "tanitim")).toBe("true");
    expect(metin(u, "hasta")).toBe("Pamuk");
    expect(metin(u, "calisan")).toBe("2");
    expect(metin(u, "gercekHasta")).toBe("Gerçek Hasta");
    await act(async () => tanitimDeposu.kapat("kullanici"));
    expect(metin(u, "tanitim")).toBe("false");
    expect(metin(u, "hasta")).toBe("Gerçek Hasta");
    expect(metin(u, "calisan")).toBe("");
  });

  it.each([
    ["GERÇEK bobin çalışmaya başlar (başka cihaz)", { coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 5)) }, "gercekKart", "5"],
    ["GERÇEK seans başlar", { activeTreatment: { mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 9, elapsedSec: 5, durationSec: 600, isActive: true } }, "gercekKart", ""],
    ["ACİL DURDUR mandalı kurulur (başka cihazdan basıldı)", { estopMandali: { aktif: true } }, "acilDurdur", ""],
  ])("KRİTİK SIRA: tanıtım sürerken %s → AYNI çizimde gerçek görüntü + tanıtım kapanır", async (_ad, ek, neden, calisan) => {
    const u = await ciz();
    await tanitimdaSeansBaslat();
    expect(metin(u, "tanitim")).toBe("true");
    cizimler.length = 0;
    await act(async () => {
      mockWs.onMessage?.({ type: "snapshot", data: gercekAnlik(ek) });
    });
    // AYNI çizimde: gerçek görüntü geldikten sonraki HİÇBİR çizimde tanıtım (sahte kart / örnek hasta) görünmez.
    expect(cizimler.length).toBeGreaterThan(0);
    expect(cizimler.filter((c) => c.tanitim || c.hasta === "Pamuk")).toEqual([]);
    expect(metin(u, "tanitim")).toBe("false");
    expect(metin(u, "hasta")).toBe("Gerçek Hasta");
    expect(metin(u, "calisan")).toBe(calisan);
    expect(tanitimDeposu.acikMi()).toBe(false);
    expect(tanitimDeposu.durum().sonKapanis).toBe(neden);
  });

  it("KRİTİK SIRA: gerçek bobin çalışırken GERÇEK ACİL DURDUR çubuğu tanıtımın arkasında KALMAZ (görünür)", async () => {
    const u = await ciz();
    await act(async () => tanitimDeposu.ac(null, { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" }));
    expect(u.queryByTestId("acil-durdur-cubugu")).toBeNull(); // tanıtım boşta: sahte kart da boşta
    await act(async () => {
      mockWs.onMessage?.({ type: "snapshot", data: gercekAnlik({ coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 1)) }) });
    });
    expect(u.queryByTestId("acil-durdur-cubugu")).not.toBeNull();
  });

  it("tanıtım seansı sürerken sahte kartın geçen süresi saniyede bir ilerler; tanıtım kapanınca sayaç durur", async () => {
    jest.useFakeTimers();
    try {
      const u = await ciz();
      await tanitimdaSeansBaslat();
      expect(metin(u, "gecen")).toBe("0");
      simdi += 3000;
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      expect(metin(u, "gecen")).toBe("3");
      await act(async () => tanitimDeposu.kapat("kullanici"));
      expect(metin(u, "gecen")).toBe("0");
    } finally {
      jest.useRealTimers();
    }
  });

  it("Y707: bağlantı yokken de tanıtım yürür (ekranlar örnek karta bağlı); başlıktaki bağlantı durumu GERÇEĞİ söyler, kapanınca hepsi gerçek", async () => {
    const u = await ciz();
    await act(async () => mockWs.onState?.(false));
    expect(metin(u, "baglanti")).toBe("false offline false false");
    await tanitimdaSeansBaslat();
    expect(metin(u, "baglanti")).toBe("true offline false false");
    await act(async () => tanitimDeposu.kapat("kullanici"));
    expect(metin(u, "baglanti")).toBe("false offline false false");
  });

  it("KRİTİK SIRA (DA-37): tanıtımda `gercekWsConnected` bağlantının gerçeğini izler (kopuk → sonradan bağlanır → yine kopar)", async () => {
    await ciz();
    await act(async () => mockWs.onState?.(false));
    await tanitimdaSeansBaslat();
    expect([gercekBagli, cizimler.at(-1)!.bagli]).toEqual([false, true]);
    await act(async () => mockWs.onState?.(true));
    expect(gercekBagli).toBe(true);
    await act(async () => mockWs.onState?.(false));
    expect(gercekBagli).toBe(false);
  });

  it("KRİTİK KARŞIT: tanıtım sürerken gerçek bobin çalışmaya başlar, sonra bağlantı KOPAR → tanıtım kapalı, bağlantı / belirsizlik gerçek, ACİL DURDUR ekranda", async () => {
    const u = await ciz();
    await tanitimdaSeansBaslat();
    await act(async () => mockWs.onMessage?.({ type: "snapshot", data: gercekAnlik({ coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 5)) }) }));
    await act(async () => mockWs.onState?.(false));
    expect(metin(u, "tanitim")).toBe("false");
    expect(metin(u, "baglanti")).toMatch(/^false offline true /);
    expect(u.queryAllByTestId("acil-durdur-cubugu")).toHaveLength(1);
  });

  it("KRİTİK SIRA: bağlantı kopukken (HTTP yedeği) gerçek bobin çalışmaya başlar → HİÇBİR çizimde 'bağlı' denmez", async () => {
    const u = await ciz();
    await act(async () => mockWs.onState?.(false));
    await tanitimdaSeansBaslat();
    cizimler.length = 0;
    await act(async () => mockWs.onMessage?.({ type: "snapshot", data: gercekAnlik({ coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, i === 5)) }) }));
    expect(metin(u, "calisan")).toBe("5");
    expect(cizimler.length).toBeGreaterThan(0);
    expect(cizimler.filter((c) => c.bagli)).toEqual([]);
  });

  it("sağlayıcının HTTP yenilemesi tanıtımda da GERÇEK sunucudan okur (`gercek: true`)", async () => {
    const u = render(
      <LiveDataProvider>
        <Probe />
      </LiveDataProvider>,
    );
    await act(async () => {});
    const cagri = mockApiGet.mock.calls.find(([p]) => p === "/dashboard-snapshot");
    expect(cagri?.[2]).toMatchObject({ gercek: true });
    u.unmount();
  });
});
