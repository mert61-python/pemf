// Author: mertaygn, cglrgrkn
/**
 * INC-D-22 (D:G2a kapanışı K-d14, Y597 · R243 E:G4b) — soğuk açılışta (backend 2,5–4 dk yanıtsız, DY-4) telefonun bağlantı rehberi
 * "Cihaz bulunamadı" değil "Cihaz hazırlanıyor…" der. Kanıt ağ tanısından GEÇ gelir (bulut kaydı + sağlık yoklaması) → giriş metni tanı
 * gelince yeniden çizilir; bağlantı sonradan kurulursa iddia düşer; eşleştirilmemiş nedeniyle açıldıysa tanı hiç koşmaz.
 */
let mockWs = false;
let mockTaniCoz: (v: unknown) => void = () => {};
const mockTani = jest.fn(
  () =>
    new Promise((c) => {
      mockTaniCoz = c;
    }),
);
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {}, reconnect: jest.fn(), wsConnected: mockWs }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({
  ...jest.requireActual("@/services/agTanisi"),
  agTanisiYap: () => mockTani(),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide, TANI_YENILEME_MS } from "@/components/domain/DevicePairingGuide";

const HAZIR = i18n.t("ayarlar.eslestirmeRehberi.hazirlaniyor");
const BULUNAMADI = /Cihaz bulunamadı/;
const hazirMi = (u: ReturnType<typeof render>) => u.queryByText(HAZIR) !== null;
const bulunamadiMi = (u: ReturnType<typeof render>) => u.queryByText(BULUNAMADI) !== null;

beforeEach(() => {
  mockWs = false;
  mockTani.mockClear();
  // INC-E-16: rehberin tanı yenileme aralığı GERÇEK zamanlayıcıyla kurulursa (temizlenmeyen aralık mutantı) jest süreci hiç çıkmaz →
  // dosya boyunca SAHTE zamanlayıcı; aralık sızarsa iddia düşer, süreç asılı kalmaz.
  jest.useFakeTimers();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

it("KRİTİK INC-D-22 (geç gelen veri): tanı 'hazirlaniyor' SONRADAN gelince giriş 'bulunamadı'dan 'Cihaz hazırlanıyor…'ya döner + kutu", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(hazirMi(u)).toBe(false); // tanı henüz yok → bulunamadı
  expect(bulunamadiMi(u)).toBe(true);
  await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
  expect(hazirMi(u)).toBe(true);
  expect(bulunamadiMi(u)).toBe(false);
  expect(u.getByTestId("tani-kutusu")).toBeTruthy();
  expect(u.getByText(i18n.t("ayarlar.ag.hazirlaniyorBaslik"))).toBeTruthy();
});

it("KRİTİK INC-D-22: bağlantı SONRADAN kurulursa 'hazırlanıyor' iddiası düşer (her çizimde yeniden hesaplanır)", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
  expect(hazirMi(u)).toBe(true);
  mockWs = true;
  u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => {});
  expect(hazirMi(u)).toBe(false);
});

it("KARŞIT INC-D-22: başka teşhiste (farklı ağ) giriş 'bulunamadı' KALIR; eşleştirilmemişte tanı hiç koşmaz", async () => {
  const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
  await act(async () => mockTaniCoz({ durum: "farkli_ag", cihazIp: "192.168.1.5" }));
  expect(hazirMi(u)).toBe(false);
  expect(bulunamadiMi(u)).toBe(true);
  mockTani.mockClear();
  const e = render(<DevicePairingGuide visible onClose={jest.fn()} neden="eslesmemis" />);
  await act(async () => {});
  expect(mockTani).not.toHaveBeenCalled();
  expect(hazirMi(e)).toBe(false);
});

it("KRİTİK INC-E-16 (E-G4b-PUI-2): bağlantı SONRADAN kurulunca tanı KUTUSU da düşer — giriş metniyle çelişen 'hazırlanıyor' / izolasyon kalmaz", async () => {
  for (const tani of [{ durum: "hazirlaniyor" }, { durum: "izolasyon", cihazIp: "192.168.1.5" }]) {
    mockWs = false;
    const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => mockTaniCoz(tani));
    expect(u.queryByTestId("tani-kutusu")).not.toBeNull(); // bağlantısızken kanıt gösterilir (assert — mutant "ölçülemedi"ye düşmez)
    mockWs = true;
    u.rerender(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => {});
    expect(u.queryByTestId("tani-kutusu")).toBeNull(); // eskiden kutu "Cihaz hazırlanıyor…" demeye devam ediyordu
    expect(u.queryByText(i18n.t("ayarlar.ag.hazirlaniyorBaslik"))).toBeNull();
    u.unmount();
  }
});

it("KRİTİK INC-E-16 (INC-E-13 ters yönü): rehber bağlantısız AÇIK KALDIKÇA tanı yenilenir — 5 dk sınırı aynı açılışta devreye girer", async () => {
  jest.useFakeTimers();
  try {
    const u = render(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => mockTaniCoz({ durum: "hazirlaniyor" }));
    expect(hazirMi(u)).toBe(true);
    expect(mockTani).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS - 1); });
    expect(mockTani).toHaveBeenCalledTimes(1); // aralık dolmadan yeniden koşmaz
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(mockTani).toHaveBeenCalledTimes(2); // eskiden tanı açılış başına BİR kez koşuyordu
    await act(async () => mockTaniCoz({ durum: "cihaz_kapali" })); // GEÇ gelen yeni teşhis yeniden çizilir
    expect(hazirMi(u)).toBe(false);
    expect(bulunamadiMi(u)).toBe(true);
    expect(u.queryByTestId("tani-kutusu")).not.toBeNull();
    mockTani.mockImplementationOnce(() => Promise.reject(new Error("ağ yok")));
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS); });
    expect(mockTani).toHaveBeenCalledTimes(3);
    expect(u.queryByTestId("tani-kutusu")).not.toBeNull(); // yenileme düşerse önceki teşhis kalır
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS); });
    expect(mockTani).toHaveBeenCalledTimes(4);
    u.unmount();
    await act(async () => mockTaniCoz({ durum: "hazirlaniyor" })); // kapanıştan sonra dönen yanıt yazılmaz (iptal)
  } finally {
    jest.useRealTimers();
  }
});

it("KARŞIT INC-E-16: bağlıyken, eşleştirilmemiş nedenle ya da rehber kapanınca tanı YENİLENMEZ", async () => {
  jest.useFakeTimers();
  try {
    mockWs = true;
    const a = render(<DevicePairingGuide visible onClose={jest.fn()} />);
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS * 3); });
    expect(mockTani).toHaveBeenCalledTimes(1); // yalnız açılış tanısı
    a.unmount();
    mockWs = false;
    mockTani.mockClear();
    const b = render(<DevicePairingGuide visible neden="eslesmemis" onClose={jest.fn()} />);
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS * 3); });
    expect(mockTani).not.toHaveBeenCalled();
    b.unmount();
    const c = render(<DevicePairingGuide visible onClose={jest.fn()} />);
    expect(mockTani).toHaveBeenCalledTimes(1);
    c.rerender(<DevicePairingGuide visible={false} onClose={jest.fn()} />);
    await act(async () => { jest.advanceTimersByTime(TANI_YENILEME_MS * 3); });
    expect(mockTani).toHaveBeenCalledTimes(1);
    c.unmount();
  } finally {
    jest.useRealTimers();
  }
});
