// Author: mertaygn, cglrgrkn
/**
 * ZG-1 (sahip 13 Kasım 2026) — WEB (canvas) grafiği: altta ANLIK SAAT etiketleri; pencere (son 30 sn) eksen aralığını ve eğriyi YALNIZ
 * penceredeki noktalardan kurar; grafikte sürükleyerek seçilen aralık `onAralikSec`e saniye olarak döner. Çizim kodu GERÇEK; canvas
 * bağlamı kaydedici sahte (`fillText` metin + renk).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { RealtimeChart } from "@/components/visual/RealtimeChart";

const yerel = (s: number, d: number, sn: number) => new Date(2026, 10, 13, s, d, sn).getTime() / 1000;
const T0 = yerel(15, 25, 0);
// 120 sn, 1 Hz: ilk 89 sn 5,0 mT, son 31 sn 1,0 mT (pencere [tMax − 30, tMax] uçlar dahil) (pencere son 30 sn'de eksen ~1'e iner)
const GECMIS: any = { 1: Array.from({ length: 120 }, (_, i) => ({ timestamp: T0 + i, magneticMt: i < 89 ? 5 : 1, objectTemp: 30 })) };

const AD = (id: number) => `Bobin ${id}`;

function kaydediciTuval() {
  const secim: number[][] = [];
  const yazilar: { metin: string; hiza: string }[] = [];
  const durum: Record<string, unknown> = { textAlign: "" };
  const ctx = new Proxy(durum, {
    get(h, ad: string) {
      if (ad === "fillText") return (metin: string) => yazilar.push({ metin: String(metin), hiza: String(h.textAlign) });
      if (ad === "clearRect") return () => (yazilar.length = 0); // yalnız SON kare
      if (ad === "measureText") return () => ({ width: 50 });
      if (ad === "fillRect") return (x: number, _y: number, w: number) => secim.push([x, w]);
      if (ad in h) return h[ad];
      return () => undefined;
    },
    set(h, ad: string, v) {
      h[ad] = v;
      return true;
    },
  });
  return { secim, tuval: { width: 0, height: 0, style: {}, getContext: () => ctx }, yazilar };
}

const gercekRaf = (global as any).requestAnimationFrame;
beforeAll(() => {
  (global as any).requestAnimationFrame = (cb: (t: number) => void) => {
    cb(0);
    return 1;
  };
});
afterAll(() => {
  (global as any).requestAnimationFrame = gercekRaf;
});

function ciz(props: Record<string, unknown>) {
  const { tuval, yazilar, secim } = kaydediciTuval();
  const u = render(<RealtimeChart history={GECMIS} visibleCoils={new Set([1])} field="magneticMt" name={AD} width={600} height={300} {...props} />, {
    createNodeMock: (el: any) => (el.type === "canvas" ? tuval : null),
  });
  return { u, yazilar, secim };
}

it("KRİTİK ZG-1: altta anlık saat etiketleri (SS:DD:ss) çizilir", async () => {
  const { yazilar } = ciz({});
  await act(async () => {});
  const saat = yazilar.filter((y) => /^\d\d:\d\d:\d\d$/.test(y.metin)).map((y) => y.metin);
  expect(saat.length).toBeGreaterThanOrEqual(3);
  expect(saat).toContain("15:26:00");
});

it("KRİTİK ZG-1: son 30 sn penceresi — mT ekseni yalnız penceredeki 1,0'lardan (5,0 dışarıda), saatler pencerede", async () => {
  const { yazilar } = ciz({ pencere: { tip: "son", sn: 30 } });
  await act(async () => {});
  const mt = yazilar.filter((y) => y.hiza === "right").map((y) => Number(y.metin.replace(",", ".")));
  expect(mt.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...mt)).toBeLessThan(2);
  const saat = yazilar.filter((y) => /^\d\d:\d\d:\d\d$/.test(y.metin)).map((y) => y.metin);
  expect(saat.every((s) => s >= "15:26:29" && s <= "15:26:59")).toBe(true);
});

it("KRİTİK ZG-1: grafikte sürükleyerek seçim → onAralikSec(bas, son) saniye; kısa sürükleme yok sayılır", async () => {
  const sec = jest.fn();
  const { u, secim } = ciz({ onAralikSec: sec });
  await act(async () => {});
  const tuvalEl = u.UNSAFE_getByType("canvas" as any);
  fireEvent(tuvalEl, "mouseDown", { nativeEvent: { offsetX: 100 } });
  fireEvent(tuvalEl, "mouseMove", { nativeEvent: { offsetX: 103 } });
  fireEvent(tuvalEl, "mouseUp", {});
  expect(sec).not.toHaveBeenCalled();
  fireEvent(tuvalEl, "mouseDown", { nativeEvent: { offsetX: 120 } });
  fireEvent(tuvalEl, "mouseMove", { nativeEvent: { offsetX: 360 } });
  expect(secim.at(-1)).toEqual([120, 240]); // seçilen aralık boyanır
  fireEvent(tuvalEl, "mouseUp", {});
  expect(sec).toHaveBeenCalledTimes(1);
  const [bas, son] = sec.mock.calls[0];
  expect(bas).toBeGreaterThan(T0);
  expect(son).toBeLessThan(T0 + 119);
  expect(son - bas).toBeGreaterThan(30);
});

it("KARŞIT (KP-5 C9): zaman damgası YOKKEN (eski backend) saat ekseni çizilmez ve sürükleme ARALIK BİLDİRMEZ (eşleme yok)", async () => {
  const sec = jest.fn();
  const ESKI: any = { 1: Array.from({ length: 40 }, (_, i) => ({ magneticMt: i % 5, objectTemp: 30 })) };
  const { u, yazilar } = ciz({ history: ESKI, onAralikSec: sec });
  await act(async () => {});
  expect(yazilar.filter((y) => /^\d\d:\d\d:\d\d$/.test(y.metin))).toHaveLength(0);
  const tuvalEl = u.UNSAFE_getByType("canvas" as any);
  fireEvent(tuvalEl, "mouseDown", { nativeEvent: { offsetX: 120 } });
  fireEvent(tuvalEl, "mouseMove", { nativeEvent: { offsetX: 360 } });
  fireEvent(tuvalEl, "mouseUp", {});
  expect(sec).not.toHaveBeenCalled();
});

// ── KP-7 B (deyim ölçüsü) ─────────────────────────────────────────────────────────────────────────────────────────────────────
it("KP-7 B: koordinatsız fare olayı (offsetX yok) seçim BAŞLATMAZ ve süren sürüklemeyi BOZMAZ", async () => {
  const sec = jest.fn();
  const { u } = ciz({ onAralikSec: sec });
  await act(async () => {});
  const tuvalEl = u.UNSAFE_getByType("canvas" as any);
  fireEvent(tuvalEl, "mouseDown", { nativeEvent: {} });
  fireEvent(tuvalEl, "mouseUp", {});
  expect(sec).not.toHaveBeenCalled();
  fireEvent(tuvalEl, "mouseDown", { nativeEvent: { offsetX: 120 } });
  fireEvent(tuvalEl, "mouseMove", { nativeEvent: {} });
  fireEvent(tuvalEl, "mouseMove", { nativeEvent: { offsetX: 360 } });
  fireEvent(tuvalEl, "mouseUp", {});
  expect(sec).toHaveBeenCalledTimes(1);
  expect(sec.mock.calls[0][1] - sec.mock.calls[0][0]).toBeGreaterThan(30);
});

it("KP-7 B: SABİT sıcaklık → eksen etiketleri 'NaN' / 'Infinity' basmaz (güvenli aralık)", async () => {
  const { yazilar } = ciz({ field: "objectTemp" });
  await act(async () => {});
  expect(yazilar.length).toBeGreaterThan(0);
  expect(yazilar.filter((y) => /NaN|Infinity/.test(y.metin))).toHaveLength(0);
});

it("KP-7 B: tuval ya da 2B bağlamı yoksa çizim sessizce atlanır (çökme yok)", async () => {
  for (const tuval of [null, { width: 0, height: 0, style: {}, getContext: () => null }]) {
    const u = render(<RealtimeChart history={GECMIS} visibleCoils={new Set([1])} field="magneticMt" name={AD} width={600} height={300} />, {
      createNodeMock: (el: any) => (el.type === "canvas" ? tuval : null),
    });
    await act(async () => {});
    expect(u.UNSAFE_getByType("canvas" as any)).toBeTruthy();
    u.unmount();
  }
});
