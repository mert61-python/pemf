/**
 * SHP-8 (c) + modal kaydırılabilirlik kapısı (`frontend/ui/tests/test_modal_kaydirilabilir_kapisi.py`, birleşik ağaçta ÖN-BİRLEŞTİRME'de KIRMIZI) — "Yedek al /
 * geri yükle" penceresi KISA / YATAY telefonda (yükseklik 360): açıklama + iki düğme + SİLER uyarısı ekrana sığmaz → gövde KAYAR (ScrollView +
 * pencereden türeyen tavan), "Kapat" gövdenin DIŞINDA sabit satırda (kaydırmadan ulaşılır). Eskiden düz View: alt kısım kırpılıyor, "Kapat"a ve
 * geri yükleme düğmesine kısa ekranda ulaşılamıyordu.
 * GERÇEK: SettingsScreen, i18n. Sahte: apiClient, bağlamlar, useResponsive (yatay telefon 800 × 360), Platform.OS = "web" (taşıma yalnız web).
 */
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(async () => true), discoverBackend: jest.fn(async () => null) }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => false),
}));
let mockYukseklik = 360;
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteTelefon({ width: 800, height: mockYukseklik, isShort: true, isLandscape: true }),
}));

import React from "react";
import { Platform, ScrollView, StyleSheet } from "react-native";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";

const t = (k: string) => i18n.t(k as never) as unknown as string;
/** Kartın yükseklik tavanı; tavan YOKSA sonsuz (iddia düşer — eşleyici istisnası değil). Gövde kartın içinde küçülür ve kayar. */
const tavanOf = (u: ReturnType<typeof render>) =>
  (StyleSheet.flatten(u.getByTestId("veri-tasima").props.style).maxHeight as number | undefined) ?? Number.POSITIVE_INFINITY;
const orijinalOS = Platform.OS;
// veri taşıma yalnız web kolunda çizilir (SettingsScreen); yerel çizici + web kolu = kısa ekran ölçüsü (jsdom'da Modal / boyut ölçülmez)
beforeAll(() => { Object.defineProperty(Platform, "OS", { configurable: true, get: () => "web" }); });
afterAll(() => { Object.defineProperty(Platform, "OS", { configurable: true, get: () => orijinalOS }); });

async function pencereAc() {
  const u = render(<SettingsScreen baslangicBolumu="yedek" />);
  await act(async () => {});
  fireEvent.press(u.getByTestId("veri-tasima-ac"));
  await act(async () => {});
  return u;
}

it("KRİTİK: kısa ekranda pencere gövdesi KAYAR (ScrollView, tavan pencere yüksekliğinden — 'Kapat' satırına yer kalır); 'Kapat' gövdenin DIŞINDA", async () => {
  mockYukseklik = 360;
  const u = await pencereAc();
  const govde = u.getByTestId("veri-tasima-govde");
  expect(govde.type === ScrollView || u.UNSAFE_getAllByType(ScrollView).some((k) => k.props.testID === "veri-tasima-govde")).toBe(true);
  // kart perde boşluğuyla pencereye sığar; fazlası gövdede kayar (gövde küçülebilir)
  expect(tavanOf(u)).toBeLessThanOrEqual(360 - 24);
  expect(StyleSheet.flatten(govde.props.style).flexShrink).toBe(1);
  // uyarılar gövdede; düğmeler DEĞİL → kaydırmadan ulaşılır
  expect(within(govde).queryByText(t("ayarlar.veriTasima.geriYukleUyari"))).not.toBeNull();
  expect(within(govde).queryByTestId("veri-tasima-ice")).toBeNull();
  expect(within(govde).queryByTestId("veri-tasima-kapat")).toBeNull();
  expect(u.queryByTestId("veri-tasima-kapat")).not.toBeNull();
});

it("tavan pencereyle büyür (uzun ekranda içerik kırpılmaz) ama en az bir taban yüksekliği korur", async () => {
  mockYukseklik = 1000;
  const uzun = tavanOf(await pencereAc());
  mockYukseklik = 100; // aşırı kısa: başlık ve düğme satırı sığacak tabanın altına inmez
  const kisa = tavanOf(await pencereAc());
  expect(uzun).toBeGreaterThan(700);
  expect(kisa).toBeGreaterThan(100);
  expect(kisa).toBeLessThan(uzun);
});
