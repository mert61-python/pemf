// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — Ayarlar ▸ "Dijital ikize canlı kamera görüntüsü": YALNIZ ikiz paketi kuruluyken görünür (paketsiz
 * üründe Simülasyon = DEMA, anahtar yok); değer okunana dek kilitli; VARSAYILAN KAPALI; açınca cihaza yazılır; yazılamazsa eylem metni
 * (bu oturumda yine geçerli); başka yerden değişince kart güncellenir. Metinler TR + EN katalogdan.
 */
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api/", apiToken: "" } }));
const mockKesif = jest.fn();
jest.mock("@/services/ikizKoprusu", () => ({
  ...jest.requireActual("@/services/ikizKoprusu"),
  ikizPaketiVarMi: (...a: unknown[]) => mockKesif(...a),
}));

import React from "react";
import i18n from "i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render } from "@testing-library/react-native";
import { IkizKamerasiKarti } from "@/components/domain/IkizKamerasiKarti";
import { IKIZ_KAMERA_ANAHTARI, ikizKameraAyariniSifirla, ikizKameraAyariYaz } from "@/services/ikizKameraAyari";
import { textOf } from "@/screens/__tests__/controlScreenKit";

const T = (k: string): string => (i18n.t as unknown as (a: string) => string)(k);

beforeEach(async () => {
  ikizKameraAyariniSifirla();
  await AsyncStorage.clear();
  mockKesif.mockReset();
});

it("DI3: ikiz paketi YOKSA kart görünmez (keşif tabanı /api'siz adres)", async () => {
  mockKesif.mockResolvedValue(false);
  const u = render(<IkizKamerasiKarti />);
  await act(async () => {});
  expect(mockKesif).toHaveBeenCalledWith("http://192.168.1.5:8000");
  expect(u.queryByTestId("ikiz-kamerasi-anahtar")).toBeNull();
  expect(u.toJSON()).toBeNull();
  u.unmount();
});

it("DI3: paket varken — varsayılan KAPALI → aç (cihaza '1') → yazılamadı metni → dışarıdan değişim yansır", async () => {
  await i18n.changeLanguage("tr");
  mockKesif.mockResolvedValue(true);
  let coz: (v: string | null) => void = () => {};
  (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(new Promise((r) => (coz = r)));
  const u = render(<IkizKamerasiKarti />);
  await act(async () => {});
  const a = () => u.getByTestId("ikiz-kamerasi-anahtar");
  expect(u.getByText(T("ayarlar.ikizKamerasi.baslik"))).toBeTruthy();
  expect(u.getByText(T("ayarlar.ikizKamerasi.aciklama"))).toBeTruthy();
  expect(a().props.accessibilityLabel).toBe(T("ayarlar.ikizKamerasi.anahtar"));
  expect(a().props.disabled).toBe(true);
  await act(async () => coz(null));
  expect(a().props.value).toBe(false);
  expect(a().props.disabled).toBe(false);
  await act(async () => fireEvent(a(), "valueChange", true));
  expect(a().props.value).toBe(true);
  expect(await AsyncStorage.getItem(IKIZ_KAMERA_ANAHTARI)).toBe("1");
  expect(u.queryByTestId("ikiz-kamerasi-hata")).toBeNull();
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk dolu"));
  await act(async () => fireEvent(a(), "valueChange", false));
  expect(a().props.value).toBe(false);
  expect(textOf(u.getByTestId("ikiz-kamerasi-hata"))).toBe(T("ayarlar.ikizKamerasi.hata"));
  await act(async () => {
    await ikizKameraAyariYaz(true);
  });
  expect(a().props.value).toBe(true);
  u.unmount();
});

it("DI3: metinler İngilizce katalogda da var ve Türkçeden farklı", async () => {
  await i18n.changeLanguage("en");
  mockKesif.mockResolvedValue(true);
  const u = render(<IkizKamerasiKarti />);
  await act(async () => {});
  expect(u.getByText("Live camera image in the digital twin")).toBeTruthy();
  expect(T("ayarlar.ikizKamerasi.aciklama")).toMatch(/never recorded/);
  u.unmount();
  await i18n.changeLanguage("tr");
  expect(T("ayarlar.ikizKamerasi.baslik")).toBe("Dijital ikize canlı kamera görüntüsü");
});

it("DI3: keşif / ayar gelmeden kart kapanırsa geç yanıt yok sayılır", async () => {
  let kesifCoz: (v: boolean) => void = () => {};
  mockKesif.mockReturnValue(new Promise((r) => (kesifCoz = r)));
  let ayarCoz: (v: string | null) => void = () => {};
  (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(new Promise((r) => (ayarCoz = r)));
  const u = render(<IkizKamerasiKarti />);
  u.unmount();
  await act(async () => {
    kesifCoz(true);
    ayarCoz("1");
  });
  expect(mockKesif).toHaveBeenCalledTimes(1);
});
