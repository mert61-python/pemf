// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A12 — cihazın kendi ekranı dar pencereyken «Kayıtlarınızın yedek anahtarını saklayın» satırı nedenini yazmıyordu ve açılmıyordu.
 * Dar pencerede satır, telefondaki kardeşi gibi dokununca açılır ve nedeni yazar; geniş pencerede açıklama satırın içindedir.
 */
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => ({ warn: true })), apiPost: jest.fn() }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/utils/recoveryPrint", () => ({ kurtarmaKodunuYazdir: jest.fn(() => true) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: {} }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { RecoveryCodeBanner } from "@/components/domain/RecoveryCodeBanner";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import en from "@/i18n/en/band.json";
import tr from "@/i18n/tr/band.json";

const depo = { setItem: async () => undefined };
const wide = (width: number) =>
  jest.spyOn(jest.requireActual("react-native"), "useWindowDimensions").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
const open = async () => { const u = render(<RecoveryCodeBanner />); await act(async () => {}); return u; };
const count = (u: ReturnType<typeof render>, text: string) => u.queryAllByText(text).length;

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
  jest.restoreAllMocks();
});

it.each([["tr", tr], ["en", en]] as const)("KRİTİK (%s): dar pencerede satıra dokununca nedeni yazar, yeniden dokununca kapanır; [Göster] ve X yerinde", async (lang, words) => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec(lang, depo); });
  wide(390);
  const { baslik, aciklamaSade, koduGoster, sonraHatirlatEtiketi } = words.kurtarma;
  const u = await open();
  const row = () => u.getByRole("button", { name: new RegExp(baslik) });
  expect([row().props.accessibilityState, count(u, aciklamaSade)]).toEqual([{ expanded: false }, 0]);
  fireEvent.press(u.getByText(baslik));
  expect([row().props.accessibilityState, count(u, aciklamaSade)]).toEqual([{ expanded: true }, 1]);
  expect([count(u, koduGoster), u.queryAllByLabelText(sonraHatirlatEtiketi).length]).toEqual([1, 1]);
  fireEvent.press(u.getByText(baslik));
  expect(count(u, aciklamaSade)).toBe(0);
});

it("geniş pencerede açıklama satırın içinde, açılacak bölüm yok; açıkken genişletilen pencerede iki kez yazmaz", async () => {
  const { baslik, aciklamaKisa, aciklamaSade } = tr.kurtarma;
  const size = wide(390);
  const u = await open();
  fireEvent.press(u.getByText(baslik));
  size.mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
  u.rerender(<RecoveryCodeBanner />);
  expect([count(u, aciklamaKisa), count(u, aciklamaSade)]).toEqual([1, 0]);
  expect(u.queryAllByRole("button", { name: new RegExp(baslik) })).toHaveLength(0);
});
