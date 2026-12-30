// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 İNC S-2 — Simülasyon sayfası durdurmanın doğrulanıp doğrulanmadığını bilir ve uygulamayla aynı şeyi söyler. Sunucu bobinleri teyitten
 * bağımsız `running:false` yayınlar, teyit sonradan gelir: her adım bir sonraki iletiye yansır.
 */
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import fs from "fs";
import path from "path";
import { act, renderHook } from "@testing-library/react-native";
import { useTwinBridge } from "@/hooks/useTwinBridge";
import { KRITIK_YEDEK } from "@/i18n/critical";
import { STOP_PROOF_WAIT_MS, yerelTeyitsizDuyur } from "@/services/estopReasons";
import { durumIletisi } from "@/services/twinBridge";

const coils = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, frequencyHz: 50, dutyCycle: 25, phase: 0 }));
const latch = { aktif: true, zaman: 100, neden: "emergency_stop" };
const proof = (teyitli: boolean, over = {}) => ({ teyitli, zaman: 101, calisiyordu: true, ...over });

function open() {
  const send = jest.fn();
  const { rerender, unmount } = renderHook(() => useTwinBridge(send, []));
  return {
    unmount,
    after(snapshot: object, ms = 500) {
      mockCtx.snapshot = { stm: "online", coils, ...snapshot };
      rerender({});
      act(() => jest.advanceTimersByTime(ms));
      return JSON.parse(send.mock.calls.at(-1)![0]).durdurmaTeyidi;
    },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mockCtx, { wsConnected: true, telemetryStale: false, alanHaritasi: null, alanAbone: jest.fn(), snapshot: { stm: "online", coils } });
});
afterEach(() => jest.useRealTimers());

it("kilit, sonra teyitsiz, sonra teyit: her biri sonraki iletide", () => {
  const u = open();
  expect(u.after({})).toBeNull();
  expect(u.after({ estopMandali: latch })).toBe("bekleniyor");
  expect(u.after({ estopMandali: latch, estopTeyit: proof(false) })).toBe("yok");
  expect(u.after({ estopMandali: latch, estopTeyit: proof(true) })).toBeNull();
  expect(u.after({ estopTeyit: proof(false) })).toBe("yok"); // kilit açıldı, durma doğrulanmamış
  expect(u.after({ estopTeyit: proof(false, { calisiyordu: false }) })).toBeNull(); // durdurulduğunda bobin çalışmıyordu
});

it("teyit beklenen sürede hiç gelmezse doğrulanamadı sayılır", () => {
  const u = open();
  expect(u.after({ estopMandali: latch }, STOP_PROOF_WAIT_MS - 500)).toBe("bekleniyor");
  u.after({ estopMandali: latch });
  expect(u.after({ estopMandali: latch })).toBe("yok");
});

it("bu cihazdaki basış doğrulanamadıysa sayfa da öyle söyler", () => {
  const u = open(), bar = {};
  act(() => yerelTeyitsizDuyur(bar, true));
  expect(u.after({})).toBe("yok");
  act(() => yerelTeyitsizDuyur(bar, false));
  expect(u.after({})).toBeNull();
});

it("bağlantı kurulmadan önce de ileti hazırlanır", () => {
  expect(durumIletisi(null).durdurmaTeyidi).toBeNull();
});

it("sayfanın uyarısı uygulamanın ACİL DURDUR uyarısıyla aynı cümledir (TR + EN)", () => {
  for (const [language, noField] of [["tr", "Alan gösterilmiyor."], ["en", "No field is shown."]] as const) {
    const page = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../../dema-simulator/src/i18n/${language}.json`), "utf8")).live;
    expect(page.unconfirmed).toBe(`${KRITIK_YEDEK[language]["guvenlik.acilDurdur.teyitsizGovde"]} ${noField}`);
    expect(page.stopping).toContain(noField);
  }
});
