// Author: mertaygn, cglrgrkn
/**
 * BG96 [GERİ] — AI Pro sürerken "Bobin durumu" tablosu kabin çizimiyle aynı canlı kaynaktan okur. Kamera kopunca bobinler duruyor, tablo ise son
 * karenin planını "çalışıyor · %50" göstermeyi sürdürüyordu. GERÇEK: panel, tablo, katalog. SAHTE: ağ, canlı durum.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockStatus: Record<string, unknown> = {};
let mockLive: Record<string, unknown> = {};
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string) => (path === "/ai/pro/status" ? mockStatus : null)),
  apiPost: jest.fn(async () => ({ status: "success" })),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return { CameraView: R.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, render } from "@testing-library/react-native";
import React from "react";
import { textOf } from "@/components/ui/__tests__/textOf";
import { AiProPanel } from "../AiProPanel";
import { liveCoils } from "../aipro/liveCoils";

const IDS = [1, 2, 3, 4, 5, 6, 7];
const FRAME = { imageBase64: "AAAA", imageW: 640, imageH: 480, detected: true, perCoil: IDS.map((id) => ({ id, freq: 100, duty: 50, phase: 10 * id, suruldu: true })) };
/** Kartın bildirdiği bobinler; `duty` / `phase` karttan. */
const coils = (running: boolean, only = IDS) => IDS.map((id) => ({ id, connected: true, running: running && only.includes(id), frequencyHz: 100, dutyCycle: 42, phase: 5 }));
const card = (running: boolean, over: object = {}) => ({ stm: "online", estopMandali: { aktif: false }, coils: coils(running), ...over });
const LIVE = { wsConnected: true, haveRealData: true, telemetryStale: false };
const DRIVING = { active: true, localized: true, model: "petri", targetsModel: "petri", targets: [], organId: 11, ownerClientId: "web-id" };
const paused = (neden: string) => ({ ...DRIVING, kayipDuraklatma: { aktif: true, neden } });

const panel = () => <AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />;
type View = ReturnType<typeof render>;
const settle = () => act(async () => { await Promise.resolve(); });
const poll = async () => { for (let i = 0; i < 13; i++) await act(async () => { jest.advanceTimersByTime(250); await Promise.resolve(); }); };
const live = async (u: View, next: Record<string, unknown>) => { mockLive = { ...LIVE, ...next }; u.rerender(panel()); await settle(); };
const rows = (u: View) => u.getByTestId("ai-pro-bobin-satirlari").children.map((r: Parameters<typeof textOf>[0]) => textOf(r).replace(/^Bobin \d /, ""));
const all = (text: string) => IDS.map(() => text);
const PLAN = IDS.map((id) => `çalışıyor %50 ${10 * id}°`);
const STOPPED = all("duruyor — —");
const UNKNOWN = all("— — —");

async function open(next: Record<string, unknown>, status: Record<string, unknown> = DRIVING) {
  mockStatus = status;
  mockLive = { ...LIVE, ...next };
  const u = render(panel());
  await settle();
  await settle();
  return u;
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("bobinler durdu, son kare ekranda kaldı → plan değeri yazılmaz", () => {
  it.each([["kamera koptu", "kamera"], ["hedef kayboldu", "hedef"], ["plaka doğrulanamadı", "plaka"], ["ölçüm yavaş", "yavas"], ["bilinmeyen neden", "onay"]])("KRİTİK: %s", async (_ad, neden) => {
    const u = await open({ snapshot: card(true), aiVisionData: FRAME });
    expect(rows(u)).toEqual(PLAN);
    mockStatus = paused(neden);
    await live(u, { snapshot: card(false), aiVisionData: FRAME });
    expect(rows(u)).toEqual(STOPPED); // duraklatma nedeni 3 sn'lik okumayla gelmeden de
    await poll();
    expect(rows(u)).toEqual(STOPPED);
  });

  it("KRİTİK: ACİL DURDUR — kart durdurmayı doğruladıysa 'duruyor'; doğrulamadıysa iki söz de yazmaz", async () => {
    const u = await open({ snapshot: card(true), aiVisionData: FRAME });
    const latch = { estopMandali: { aktif: true, neden: "manual" } };
    await live(u, { snapshot: card(true, latch), aiVisionData: FRAME }); // kilit, bobinlerin durumundan önce geldi
    expect(rows(u)).toEqual(UNKNOWN);
    await live(u, { snapshot: card(false, { ...latch, estopTeyit: { teyitli: false, calisiyordu: true } }) });
    expect(rows(u)).toEqual(UNKNOWN);
    await live(u, { snapshot: card(false, { ...latch, estopTeyit: { teyitli: true } }) });
    expect(rows(u)).toEqual(STOPPED);
  });

  it("KRİTİK SIRA (H4): kilit ve sıfırlanmış bobin durumu, durdurmanın teyidinden önce gelir → teyit gelene dek 'duruyor' yazmaz", async () => {
    const u = await open({ snapshot: card(true, { estopTeyit: { teyitli: true, zaman: 50 } }), aiVisionData: FRAME });
    const latch = { estopMandali: { aktif: true, neden: "manual", zaman: 100 } };
    await live(u, { snapshot: card(false, latch) });
    expect(rows(u)).toEqual(UNKNOWN);
    await live(u, { snapshot: card(false, { ...latch, estopTeyit: { teyitli: true, zaman: 50 } }) }); // önceki durdurmanın teyidi
    expect(rows(u)).toEqual(UNKNOWN);
    await live(u, { snapshot: card(false, { ...latch, estopTeyit: { teyitli: true, zaman: 100.2 } }) });
    expect(rows(u)).toEqual(STOPPED);
  });

  it.each([
    ["önceki oturumdan kalan kilit", { oncekiOturum: true, neden: "manual" }],
    ["kartın kendi bekçisiyle durduğu kilit", { neden: "stm_watchdog_timeout" }],
  ])("KARŞIT (H4): %s teyit beklemez, tablo '—'de takılmaz", async (_n, latch) => {
    const u = await open({ snapshot: card(false, { estopMandali: { aktif: true, zaman: 100, ...latch } }), aiVisionData: FRAME });
    expect(rows(u)).toEqual(STOPPED);
  });

  it.each([
    ["teyit gelmiş", { neden: "manual" }, { estopTeyit: { teyitli: true, zaman: 100.2 } }],
    ["önceki oturumdan kalan kilit", { oncekiOturum: true, neden: "manual" }, {}],
  ])("KRİTİK (H4): kilit takılıyken kart hâlâ 'çalışıyor' diyorsa tablo bunu yazmaz: %s", async (_n, latch, over) => {
    const u = await open({ snapshot: card(true, { estopMandali: { aktif: true, zaman: 100, ...latch }, ...over }), aiVisionData: FRAME });
    expect(rows(u)).toEqual(UNKNOWN);
  });

  it("KRİTİK: duraklatılmışken gelen yeni karenin planı da yazılmaz ('sürülmedi (plan %50)' yerine 'duruyor')", async () => {
    const frame = { ...FRAME, perCoil: FRAME.perCoil.map((c) => ({ ...c, suruldu: false })) };
    const u = await open({ snapshot: card(false), aiVisionData: frame }, paused("hedef"));
    expect(rows(u)).toEqual(STOPPED);
  });
});

describe("bobin sürülüyor, kare gecikti → 'durdu' denmez", () => {
  it("KRİTİK SIRA: canlı durum önce, kare sonra: önce kartın değerleri, kare gelince planın değerleri", async () => {
    const u = await open({ snapshot: card(true), aiVisionData: undefined });
    expect(rows(u)).toEqual(all("çalışıyor %42 5°"));
    await live(u, { snapshot: card(true), aiVisionData: FRAME });
    expect(rows(u)).toEqual(PLAN);
    await live(u, { snapshot: card(true), aiVisionData: undefined }); // yayın kesildi, kart sürüyor
    expect(rows(u)).toEqual(all("çalışıyor %42 5°"));
  });

  it("KRİTİK SIRA: kare önce, canlı durum sonra: kart bildirene dek 'çalışıyor' denmez", async () => {
    const u = await open({ snapshot: card(false), aiVisionData: FRAME });
    expect(rows(u)).toEqual(STOPPED);
    await live(u, { snapshot: card(true), aiVisionData: FRAME });
    expect(rows(u)).toEqual(PLAN);
  });

  it("her bobin kendi durumunu söyler: yalnız 2 ve 6 sürülüyorsa", async () => {
    const u = await open({ snapshot: card(true, { coils: coils(true, [2, 6]) }), aiVisionData: FRAME });
    expect(rows(u)).toEqual(IDS.map((id, i) => ([2, 6].includes(id) ? PLAN[i] : "duruyor — —")));
  });

  it("Sürdür'den sonra kart yeniden sürünce 'çalışıyor' geri gelir", async () => {
    const u = await open({ snapshot: card(false), aiVisionData: FRAME }, paused("kamera"));
    expect(rows(u)).toEqual(STOPPED);
    mockStatus = DRIVING;
    await live(u, { snapshot: card(true), aiVisionData: FRAME });
    await poll();
    expect(rows(u)).toEqual(PLAN);
  });
});

it.each([
  ["bağlantı yok", { wsConnected: false }, {}],
  ["veri 20 sn'den eski", { telemetryStale: true }, {}],
  ["gerçek veri hiç gelmedi", { haveRealData: false }, {}],
  ["kart bağlı değil", {}, { stm: "offline" }],
  ["kart durumu bilinmiyor", {}, { stm: "warning" }],
  ["bobin listesi yok", {}, { coils: undefined }],
])("KRİTİK: %s → ne 'çalışıyor' ne 'duruyor'", async (_ad, ctx, over) => {
  for (const running of [true, false]) {
    const u = await open({ ...ctx, snapshot: { ...card(running), ...over }, aiVisionData: FRAME });
    expect(rows(u)).toEqual(UNKNOWN);
    u.unmount();
  }
});

it("tanıtımda örnek kartın durumu yazılır (gerçek veri beklenmez)", async () => {
  const u = await open({ haveRealData: false, tanitimAcik: true, snapshot: card(true), aiVisionData: FRAME });
  expect(rows(u)).toEqual(PLAN);
});

it("plan sürmüyorken çalışan bobinin fazını bildirmeyen kart: 0 yazılır, satır düşmez", () => {
  const snapshot = { ...card(true), coils: [{ ...coils(true)[0], phase: undefined }] };
  expect(liveCoils([{ id: 1, freq: 100, duty: 0, phase: 30 }], { ...LIVE, snapshot } as never)).toEqual([{ id: 1, freq: 100, duty: 42, phase: 0, run: "running" }]);
});
