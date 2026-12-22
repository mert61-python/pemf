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
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: mockWs }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/services/agTanisi", () => ({
  ...jest.requireActual("@/services/agTanisi"),
  agTanisiYap: () => mockTani(),
}));

import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n from "i18next";

import { DevicePairingGuide } from "@/components/domain/DevicePairingGuide";

const HAZIR = i18n.t("ayarlar.eslestirmeRehberi.hazirlaniyor");
const BULUNAMADI = /Cihaz bulunamadı/;
const hazirMi = (u: ReturnType<typeof render>) => u.queryByText(HAZIR) !== null;
const bulunamadiMi = (u: ReturnType<typeof render>) => u.queryByText(BULUNAMADI) !== null;

beforeEach(() => {
  mockWs = false;
  mockTani.mockClear();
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
