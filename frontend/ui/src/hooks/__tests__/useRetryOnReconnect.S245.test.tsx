// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #37 — bilgisayar geri gelince okunamamış liste kendini yeniler (GEÇ GELEN VERİ): ret bağlantıdan önce de sonra da gelebilir. Bağlantı
 * dururken süren hata (503) sonsuz istek üretmez: her kopuş bir deneme hakkı verir.
 */
let mockLive: { wsConnected: boolean; gercekWsConnected?: boolean };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));

import { renderHook } from "@testing-library/react-native";
import { useRetryOnReconnect } from "@/hooks/useRetryOnReconnect";

const retry = jest.fn();
let failed: boolean;
let h: ReturnType<typeof renderHook<void, object>>;
const start = (connected: boolean, hasFailed: boolean) => {
  mockLive = { wsConnected: connected };
  failed = hasFailed;
  h = renderHook(() => useRetryOnReconnect(failed, retry), { initialProps: {} });
};
const step = (connected: boolean, hasFailed: boolean) => { mockLive = { wsConnected: connected }; failed = hasFailed; h.rerender({}); };
beforeEach(() => retry.mockClear());

it("KRİTİK: ret önce, bağlantı sonra → bir kez yeniden okur", () => {
  start(false, true);
  expect(retry).not.toHaveBeenCalled();
  step(true, true);
  step(true, true);
  expect(retry).toHaveBeenCalledTimes(1);
});

it("KRİTİK (sıra): kopukken istenen okumanın reddi bağlantıdan SONRA gelirse de yeniden okur", () => {
  start(false, false);
  step(true, false);
  expect(retry).not.toHaveBeenCalled();
  step(true, true);
  expect(retry).toHaveBeenCalledTimes(1);
});

it("yeniden okuma da reddedilirse yinelemez; sonraki kopuş yeni bir deneme hakkı verir", () => {
  start(false, true);
  step(true, true);
  step(true, false);
  step(true, true);
  expect(retry).toHaveBeenCalledTimes(1);
  step(false, true);
  step(true, true);
  expect(retry).toHaveBeenCalledTimes(2);
});

it("KARŞIT: hata yokken dönen bağlantı ve bağlıyken gelen ilk ret istek yollamaz", () => {
  start(false, false);
  step(true, false);
  expect(retry).not.toHaveBeenCalled();
  h.unmount();
  start(true, true);
  expect(retry).not.toHaveBeenCalled();
});

it("tanıtımda örnek kartın bağlantısı sayılmaz: gerçek bağlantı okunur", () => {
  mockLive = { wsConnected: true, gercekWsConnected: false };
  failed = true;
  h = renderHook(() => useRetryOnReconnect(failed, retry), { initialProps: {} });
  expect(retry).not.toHaveBeenCalled();
  mockLive = { wsConnected: true, gercekWsConnected: true };
  h.rerender({});
  expect(retry).toHaveBeenCalledTimes(1);
});
