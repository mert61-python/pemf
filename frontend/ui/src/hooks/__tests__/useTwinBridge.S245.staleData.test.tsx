// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 İNC S-3 — soket açık görünürken veri donabilir (Wi-Fi düştü, bilgisayar uyudu); soket bunu en geç 40 sn'de anlar. Bu arada eski
 * ayar Simülasyon sayfasına "şu anki durum" diye gitmez: çalışan bobinde 5 sn'den eski veri gönderilmez, sayfa 3 sn sonra canlı olmadığını
 * kendisi söyler. Boşta veri akmaz, ileti yine gider.
 */
const mockCtx: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));

import { act, renderHook } from "@testing-library/react-native";
import { useTwinBridge } from "@/hooks/useTwinBridge";
import { VERI_OMRU_MS } from "@/services/twinBridge";

const card = (running: boolean) => ({ stm: "online", coils: [{ id: 1, running, frequencyHz: 50, dutyCycle: 25 }] });

function open(over: object) {
  Object.assign(mockCtx, { wsConnected: true, telemetryStale: false, tanitimAcik: false, alanHaritasi: null, alanAbone: jest.fn(), snapshot: card(true), sonVeriZamani: Date.now(), ...over });
  const send = jest.fn();
  const { rerender } = renderHook(() => useTwinBridge(send, []));
  return (ms: number, change: object = {}) => {
    Object.assign(mockCtx, change);
    rerender({});
    send.mockClear();
    act(() => jest.advanceTimersByTime(ms));
    return send.mock.calls.length;
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("çalışan bobinde veri 5 sn kesilince gönderim durur, veri gelince sürer", () => {
  const sent = open({});
  expect(sent(VERI_OMRU_MS)).toBe(10);
  expect(sent(20_000)).toBe(0);
  expect(sent(1000, { sonVeriZamani: Date.now() })).toBe(2);
});

it("uygulama seans verisini doğrulanmamış sayıyorsa bobin durumu da gitmez", () => {
  const sent = open({ snapshot: card(false) });
  expect(sent(1000)).toBe(2);
  expect(sent(1000, { telemetryStale: true })).toBe(0);
});

it("boşta ve tanıtımda verinin yaşına bakılmaz", () => {
  expect(open({ snapshot: card(false) })(60_000)).toBe(120);
  expect(open({ tanitimAcik: true })(60_000)).toBe(120);
  expect(open({ sonVeriZamani: null })(1000)).toBe(2); // gerçek veri yokken `telemetryStale` karar verir
  expect(open({ snapshot: { stm: "online" } })(60_000)).toBe(120);
});
