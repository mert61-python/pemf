// Author: mertaygn, cglrgrkn
/**
 * Üst çubuktaki seans çipi (sahip onayı, tasarım s. 177 öneri 3): süren seansın kalan süresi her ekranda. Süre yalnız sunucunun süresinden
 * sayılır; canlı durum eskiyse sayı yazılmaz.
 */
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
let mockResponse: object | null = null;
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => mockResponse) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionChip } from "@/components/ui/SessionChip";
import { gelisDamgala } from "@/services/twinBridge";

const T = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const session = (over: object = {}) => {
  const s = { isActive: true, durationSec: 600, elapsedSec: 348, ...over };
  gelisDamgala(s, Date.now() / 1000);
  return s;
};
const live = (activeTreatment: object | null, over: object = {}, snap: object = {}) => ({
  snapshot: { coils: [], stm: "online", patient: { name: "Boncuk" }, activeTreatment, ...snap },
  wsConnected: true, telemetryStale: false, haveRealData: true, ...over,
});
const left = (sure: string) => T("kabuk.seansCipi.kalan", { sure });

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  mockResponse = null;
});
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA (veri geç gelir): seans yokken çizilmez, bilgi gelince ad ve kalan süre yazılır, süre saniye saniye azalır, bitince kalkar", () => {
  mockLive = live(null);
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.toJSON()).toBeNull();
  mockLive = live(session());
  u.rerender(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.getByText("Boncuk ·")).toBeTruthy();
  expect(u.getByText(left("04:12"))).toBeTruthy();
  act(() => { jest.advanceTimersByTime(3000); });
  expect(u.getByText(left("04:09"))).toBeTruthy();
  mockLive = live({ isActive: false });
  u.rerender(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.toJSON()).toBeNull();
});

it("telefonda yalnız süre yazılır, adı ekran okuyucu söyler; dokununca Seans açılır", () => {
  const open = jest.fn();
  mockLive = live(session());
  const u = render(<SessionChip compact onPress={open} />);
  expect(u.queryByText("Boncuk ·")).toBeNull();
  fireEvent.press(u.getByLabelText(`Boncuk · ${left("04:12")}`));
  expect(open).toHaveBeenCalledTimes(1);
});

it("adsız seans «Aktif seans», süresiz seans «süresiz» der", () => {
  mockLive = live(session({ durationSec: 0 }), {}, { patient: null });
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.getByLabelText(`${T("seans.kart.aktifSeans")} · ${T("seans.kart.suresiz")}`)).toBeTruthy();
});

it.each<[string, object, object?]>([
  ["bağlantı koptu", { wsConnected: false }],
  ["telemetri eskidi", { telemetryStale: true }],
  ["kart bağlı değil", {}, { stm: "offline" }],
  ["cihaz kilitli", {}, { estopMandali: { aktif: true } }],
])("KRİTİK: %s → kalan süre UYDURULMAZ, «doğrulanamadı» söylenir", (_ad: string, over: object, snap: object = {}) => {
  mockLive = live(session(), over, snap);
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.getByText("—")).toBeTruthy();
  expect(u.getByLabelText(`Boncuk · ${T("kabuk.seansCipi.dogrulanamadi")}`)).toBeTruthy();
});

it("KRİTİK (D1.70): seans ortasında süre uzatılınca çip yeni kalan süreyi yazar (canlı yayının toplamı eski kalır)", async () => {
  mockLive = live(session());
  mockResponse = { is_active: true, elapsed_sec: 348, remaining_sec: 1200 };
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  await act(async () => {});
  expect(u.getByText(left("20:00"))).toBeTruthy();
});

it("KRİTİK (Y776): AI Pro duraklayınca süre durur ve durduğu yazar; sürünce kaldığı yerden azalır", () => {
  const stopped = T("kabuk.seansCipi.durdu", { sure: left("04:12") });
  mockLive = live(session({ sureIsliyor: false }));
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  act(() => { jest.advanceTimersByTime(5000); });
  expect(u.getByText(stopped)).toBeTruthy();
  expect(u.getByLabelText(`Boncuk · ${stopped}`)).toBeTruthy();
  mockLive = live(session({ sureIsliyor: true }));
  u.rerender(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.getByText(left("04:12"))).toBeTruthy();
  act(() => { jest.advanceTimersByTime(2000); });
  expect(u.getByText(left("04:10"))).toBeTruthy();
});

it("KRİTİK (2.4.5): seçili hasta başkaysa seansın kendi hastası yazar (AI Pro ya da başka cihaz başlattı)", () => {
  mockLive = live(session({ hastaAdi: "Zeytin" }));
  const u = render(<SessionChip compact={false} onPress={jest.fn()} />);
  expect(u.getByText("Zeytin ·")).toBeTruthy();
  expect(u.queryByText(/Boncuk/)).toBeNull();
});
