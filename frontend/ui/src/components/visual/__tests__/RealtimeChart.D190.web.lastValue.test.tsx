// Author: mertaygn, cglrgrkn
/**
 * D1.90 · İG-6.90 · 1-E inceleme i-14.1 (web yolu, AÇIK kalmıştı) — WEB (canvas): ölçülmeyen alanın SON-DEĞER ucu çizilmez
 * ve eğrisi çizilmez (kalem kalkar; 0'a düşen sahte çizgi yok).
 * ======================================================================================================================
 * ÖLÇÜLEN KÖRLÜK (1-E inceleme K14-M2): web son-değer ucunu ölçülmeyen alanda da çizen mutant 628/628 YEŞİL kalıyordu —
 * web kaydedicisi yalnız `fillText` (eksen etiketleri) tutuyordu; native kol (r=3 uç) web'i görmez.
 * Burada kaydedici 2B bağlam `arc`, çizgi ucundaki kalın adlar ve yol çizimini (`moveTo`/`lineTo` → `stroke` anındaki `strokeStyle`)
 * kaydeder; her yeniden çizim `clearRect`le başlar → yalnız SON kare ölçülür. Çizgiler tek renktedir, bobini ucundaki ad söyler (TG2b).
 * Veri: GERÇEK `LiveDataProvider` + gerçek yayın fikstürü (bobin 6 alan ölçer; bobin 7 yalnız sıcaklık, `magneticMt: 0.0`;
 * bobin 1 sıcaklık ölçmez). Çizim kodu GERÇEK `RealtimeChart`.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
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
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
const mockWs: { onMessage?: (m: any) => void; onState?: (c: boolean) => void } = {};
jest.mock("@/services/wsClient", () => ({
  connectPemfWebSocket: (onMessage: any, onState: any) => {
    mockWs.onMessage = onMessage;
    mockWs.onState = onState;
    return () => undefined;
  },
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import { LiveDataProvider, useLiveData } from "@/context/LiveDataContext";
import { RealtimeChart } from "@/components/visual/RealtimeChart";
import { WEB_FONT_STACK } from "@/theme/fonts";
import { colors } from "@/theme/tokens";

const dizi: any[] = require("./__fixtures__/sensorChart.D190.ws.json");
type Alan = "magneticMt" | "objectTemp";
type Kare = { uclar: number; adlar: string[]; egriler: number[] };

/** Kaydedici 2B bağlam: kare = `clearRect`ten sonraki çizimler; `egriler`: veri rengindeki her yolun köşe sayısı. */
function kaydediciTuval() {
  const kareler: Kare[] = [];
  let kose = 0;
  const durum: Record<string, unknown> = { fillStyle: "", strokeStyle: "", font: "" };
  const kare = () => kareler[kareler.length - 1];
  const ctx = new Proxy(durum, {
    get(h, ad: string) {
      if (ad === "clearRect") return () => kareler.push({ uclar: 0, adlar: [], egriler: [] });
      if (ad === "beginPath") return () => (kose = 0);
      if (ad === "moveTo" || ad === "lineTo") return () => (kose += 1);
      if (ad === "stroke") return () => (h.strokeStyle === colors.data ? kare().egriler.push(kose) : undefined);
      if (ad === "arc") return () => (kare().uclar += 1);
      if (ad === "fillText") return (metin: string) => (String(h.font).startsWith("600") ? kare().adlar.push(metin) : undefined);
      if (ad === "measureText") return () => ({ width: 50 });
      if (ad in h) return h[ad];
      return () => undefined;
    },
    set(h, ad: string, v) {
      h[ad] = v;
      return true;
    },
  });
  const tuval = { width: 0, height: 0, style: {}, getContext: () => ctx };
  return { tuval, kareler, durum };
}

function Grafik({ bobinler, alan }: { bobinler: number[]; alan: Alan }) {
  const { sensorHistory } = useLiveData();
  return <RealtimeChart history={sensorHistory} visibleCoils={new Set(bobinler)} field={alan} name={(id) => `Bobin ${id}`} width={600} height={300} />;
}

const gercekRaf = (global as any).requestAnimationFrame;
const gercekCaf = (global as any).cancelAnimationFrame;
beforeAll(() => {
  (global as any).requestAnimationFrame = (cb: (t: number) => void) => {
    cb(0);
    return 1;
  };
  (global as any).cancelAnimationFrame = () => undefined;
});
afterAll(() => {
  (global as any).requestAnimationFrame = gercekRaf;
  (global as any).cancelAnimationFrame = gercekCaf;
});

async function sonKare(bobinler: number[], alan: Alan = "magneticMt"): Promise<Kare> {
  const { tuval, kareler, durum } = kaydediciTuval();
  render(
    <LiveDataProvider>
      <Grafik bobinler={bobinler} alan={alan} />
    </LiveDataProvider>,
    { createNodeMock: (el: any) => (el.type === "canvas" ? tuval : null) }
  );
  await act(async () => {});
  await act(async () => {
    mockWs.onState?.(true);
  });
  for (const m of dizi) {
    await act(async () => {
      mockWs.onMessage?.(m);
    });
  }
  expect(kareler.length).toBeGreaterThan(0);
  expect(String(durum.font)).toMatch(new RegExp(`^400 \\d+px ${WEB_FONT_STACK}$`)); // tuval de sistemin yazı tipiyle yazar
  return kareler[kareler.length - 1];
}

it("aparat: yalnız bobin 6 — son karede bobin 6'nın mT eğrisi ve TEK son-değer ucu çizilir", async () => {
  const k = await sonKare([6]);
  expect(k.egriler).toHaveLength(1);
  expect(k.egriler[0]).toBeGreaterThan(1);
  expect([k.uclar, k.adlar]).toEqual([1, ["Bobin 6"]]);
});

it("KRİTİK: bobin 6 + 7 — bobin 7'nin ölçülmeyen mT'si için ne eğri, ne SON-DEĞER ucu, ne ad çizilir (0'a düşen sahte çizgi yok)", async () => {
  const k = await sonKare([6, 7]);
  expect(k.egriler).toHaveLength(1);
  expect([k.uclar, k.adlar]).toEqual([1, ["Bobin 6"]]);
});

it("KRİTİK: sıcaklık ölçmeyen bobin 1'in sıcaklık eğrisi çizilmez (web); KARŞIT: ölçen bobin 6'nınki çizilir", async () => {
  const k = await sonKare([1, 6], "objectTemp");
  expect(k.egriler).toHaveLength(1);
  expect([k.uclar, k.adlar]).toEqual([1, ["Bobin 6"]]);
});
