// Author: mertaygn, cglrgrkn
/**
 * BG79 — program seans ortasında kapanınca kart "VERİ DOĞRULANMADI" diyor ama GEÇEN / KALAN işlemeyi sürdürüyordu. Süre son doğrulanan
 * değerde durur; bilgi dönünce sunucunun süresinden sürer. Yalnız gösterim: kancanın sayacı (`current`) işler.
 */
import type { SessionClock } from "@/utils/sessionClock";

let mockClock: SessionClock | null = null;
jest.mock("@/hooks/useSessionClock", () => ({ useSessionClock: () => mockClock }));

import { renderHook } from "@testing-library/react-native";
import { useShownSessionTime, type SessionTimeInput } from "@/hooks/useShownSessionTime";

const at = (elapsedSec: number, remainingSec: number | null, ticking = true): SessionClock => ({ elapsedSec, remainingSec, ticking });
const input = (over: Partial<SessionTimeInput> = {}): SessionTimeInput => ({ active: true, stale: false, awaitingFirstData: true, elapsedSec: 0, remainingSec: 600, ...over });
const open = (over: Partial<SessionTimeInput> = {}) => renderHook((p: SessionTimeInput) => useShownSessionTime(p), { initialProps: input(over) });
const pair = (u: ReturnType<typeof open>) => [u.result.current.elapsedSec, u.result.current.remainingSec, u.result.current.frozen];

beforeEach(() => {
  mockClock = null;
  const u = open(); // önceki testin seansı kapanır: saklanan süre silinir
  u.rerender(input({ active: false }));
  u.unmount();
});

it("KRİTİK: bayata geçince 5 sn boyunca iki değer de sabit; bilgi dönünce sunucunun süresi (ileri atlar)", () => {
  mockClock = at(100, 500);
  const u = open({ elapsedSec: 99, remainingSec: 501 });
  expect(pair(u)).toEqual([100, 500, false]);
  mockClock = null;
  for (let i = 1; i <= 5; i += 1) {
    u.rerender(input({ stale: true, elapsedSec: 100 + i, remainingSec: 500 - i }));
    expect(pair(u)).toEqual([100, 500, true]);
    expect(u.result.current.current).toEqual({ elapsedSec: 100 + i, remainingSec: 500 - i }); // bitiş satırı ve kayıt kancanın sayacından
  }
  mockClock = at(160, 440);
  u.rerender(input({ elapsedSec: 160, remainingSec: 440 }));
  expect(pair(u)).toEqual([160, 440, false]);
});

it("KRİTİK: iki ekran aynı sayıyı yazar — bayatken açılan ekran da son doğrulanan değeri gösterir", () => {
  mockClock = at(200, 400);
  const first = open({ elapsedSec: 200, remainingSec: 400 });
  mockClock = null;
  first.rerender(input({ stale: true, elapsedSec: 204, remainingSec: 396 }));
  first.unmount();
  const second = open({ stale: true, elapsedSec: 230, remainingSec: 370 });
  expect(pair(second)).toEqual([200, 400, true]);
});

it("KRİTİK: başlangıç evresi bayat sayılmaz, süre işler; ilk bilgi hiç gelmezse evrenin bittiği yerde durur", () => {
  const u = open({ stale: true });
  for (const s of [0, 1, 2, 3]) {
    u.rerender(input({ stale: true, elapsedSec: s, remainingSec: 600 - s }));
    expect(pair(u)).toEqual([s, 600 - s, false]);
  }
  for (const s of [4, 5, 9]) {
    u.rerender(input({ stale: true, elapsedSec: s, remainingSec: 600 - s }));
    expect(pair(u)).toEqual([4, 596, true]);
  }
});

it("başlangıç evresinde bilgi bir kez geldiyse ya da bağlantı yoksa süre hemen durur", () => {
  mockClock = at(1, 599);
  const u = open();
  mockClock = null;
  u.rerender(input({ stale: true, elapsedSec: 2, remainingSec: 598 }));
  expect(pair(u)).toEqual([1, 599, true]);
  u.rerender(input({ active: false }));
  u.unmount();
  const offline = open({ stale: true, awaitingFirstData: false, elapsedSec: 2, remainingSec: 598 });
  offline.rerender(input({ stale: true, awaitingFirstData: false, elapsedSec: 3, remainingSec: 597 }));
  expect(pair(offline)).toEqual([2, 598, true]);
});

it("KRİTİK: önceki seansın süresi yeni seansa yazılmaz (biten seansın ardından da, başka ekranda biten seansın ardından da)", () => {
  mockClock = at(3, 597);
  const u = open();
  mockClock = null;
  u.rerender(input({ stale: true, elapsedSec: 4, remainingSec: 596 }));
  u.rerender(input({ active: false, stale: false, elapsedSec: 4, remainingSec: 596 }));
  u.rerender(input({ stale: true, elapsedSec: 0, remainingSec: 1200 }));
  expect(pair(u)).toEqual([0, 1200, false]);
  mockClock = at(300, 300);
  u.rerender(input({ elapsedSec: 300, remainingSec: 300 }));
  u.unmount();
  mockClock = null;
  const later = open({ stale: true, awaitingFirstData: false, elapsedSec: 20, remainingSec: 1180 });
  expect(pair(later)).toEqual([20, 1180, true]);
});

it("süresiz seansta kalan 0'dır; duraklama ve saat beklerken kancanın sayacı aynen geçer", () => {
  mockClock = at(50, null, false);
  const u = open({ remainingSec: 0 });
  expect([...pair(u), u.result.current.paused]).toEqual([50, 0, false, true]);
  mockClock = null;
  u.rerender(input({ elapsedSec: 52, remainingSec: 0 }));
  expect([...pair(u), u.result.current.paused]).toEqual([52, 0, false, false]);
});
