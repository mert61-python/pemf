/**
 * @jest-environment jsdom
 */
/**
 * INC-A-22 (Y602, A:G5b-1a K14 → E:G5b-5) — UX-109 kalanı: ev sahibinde "Çıkış" Ayarlar ekranının SONUNDA (taslak `ayarlar-ideal-2`;
 * menü kolu A:G5b-1a'da). Kural: kabuktaki çıkışla (`AppShell.handleLogout`) AYNI korumalı yol — söküm kapısı (seans sürerken engeller),
 * boştayken onay, birden çok açık e-posta hesabında "Tümünden çık" metni (CH1 · Y151); onay yoksa çıkılmaz. Veteriner / araştırmada
 * Ayarlar'da çıkış YOK (profil menüsünde — KARŞIT).
 * GERÇEK: SettingsScreen, i18n. Sahte: fetch, bağlamlar (söküm kapısı + çıkış casusu).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip = { isExpert: false, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
const mockCikis = jest.fn(async () => undefined);
let mockHesaplar: string[] | undefined = ["sahip@ornek.com"];
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "sahip@ornek.com", profile: {} }, logout: mockCikis, hesaplar: mockHesaplar }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
const mockKapi = jest.fn(async (_eylem: string, _opts?: unknown) => true);
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (e: string, o?: unknown) => mockKapi(e, o) }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorRig";
import { bilgisayarPenceresi, herBolumde } from "./settingsRig";

beforeEach(bilgisayarPenceresi);

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: false, isResearcher: false };
  mockHesaplar = ["sahip@ornek.com"];
  mockCikis.mockClear();
  mockKapi.mockReset();
  mockKapi.mockResolvedValue(true);
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}),
  }));
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen />);
  await s.bosalt(10);
}
const cikis = () => document.querySelector('[data-testid="ayarlar-cikis"]') as HTMLElement | null;

it("KRİTİK INC-A-22: ev sahibinde 'Çıkış yap' HER bölümde Ayarlar'ın SONUNDA (son dokunulabilir)", async () => {
  await ekran();
  const sonlar: string[] = [];
  await herBolumde(s, (b) => {
    const hepsi = Array.from(document.querySelectorAll('[role="button"], div[tabindex="0"]')) as HTMLElement[];
    sonlar.push(`${b}: ${hepsi[hepsi.length - 1]?.getAttribute("data-testid")}`);
  });
  expect(sonlar.length).toBeGreaterThanOrEqual(3);
  expect(sonlar.every((x) => x.endsWith(": ayarlar-cikis"))).toBe(true);
  expect(cikis()!.textContent).toBe(t("kabuk.cikis.etiket"));
});

it("KRİTİK: kabuktaki AYNI korumalı yol — söküm kapısı + boşta onay; onaylanınca çıkılır", async () => {
  await ekran();
  await s.testIdTikla("ayarlar-cikis");
  expect(mockKapi).toHaveBeenCalledWith(t("kabuk.cikis.eylemAdi"), {
    confirmWhenIdle: { title: t("kabuk.cikis.baslik"), body: t("kabuk.cikis.govde"), confirmLabel: t("kabuk.cikis.etiket"), onConfirmed: expect.any(Function) },
  });
  expect(mockCikis).toHaveBeenCalledTimes(1);
});

it("KRİTİK: söküm kapısı / onay REDDEDERSE (seans sürüyor ya da vazgeçildi) çıkılmaz", async () => {
  mockKapi.mockResolvedValue(false);
  await ekran();
  await s.testIdTikla("ayarlar-cikis");
  expect(mockKapi).toHaveBeenCalledTimes(1);
  expect(mockCikis).not.toHaveBeenCalled();
});

it("birden çok açık hesapta onay 'Tümünden çık' der (etiket gerçeği söyler — CH1 · Y151); hesap listesi yoksa oturum = 1 hesap", async () => {
  mockHesaplar = ["sahip@ornek.com", "es@ornek.com"];
  await ekran();
  await s.testIdTikla("ayarlar-cikis");
  expect(mockKapi).toHaveBeenLastCalledWith(t("kabuk.cikis.eylemAdi"), {
    confirmWhenIdle: { title: t("kabuk.cikis.tumHesaplar"), body: t("kabuk.cikis.tumHesaplarGovde", { hesapSayisi: 2 }), confirmLabel: t("kabuk.cikis.tumunden"), onConfirmed: expect.any(Function) },
  });
  await s.sok();
  s = new Sahne();
  mockHesaplar = undefined;
  await ekran();
  await s.testIdTikla("ayarlar-cikis");
  expect((mockKapi.mock.calls.at(-1)?.[1] as { confirmWhenIdle: { title: string } }).confirmWhenIdle.title).toBe(t("kabuk.cikis.baslik"));
});

// INC-E-34 (3) (Y679, E-G5b-5 G5b5-D3): düğmenin KENDİSİ de gerçeği söyler — kabuktaki profil menüsü gibi (AccountMenu) birden çok açık
// hesapta "Tüm hesaplardan çık"; eskiden düğme ve ekran okuyucu adı her zaman "Çıkış yap" idi, eylem ise tümünden çıkmaktı.
it("KRİTİK INC-E-34 (3): birden çok açık hesapta düğme ve erişilebilirlik adı 'Tüm hesaplardan çık'; tek hesapta 'Çıkış yap'", async () => {
  const dugme = () => document.querySelector('[data-testid="ayarlar-cikis"]') as HTMLElement;
  mockHesaplar = ["sahip@ornek.com", "es@ornek.com"];
  await ekran();
  expect([dugme().getAttribute("aria-label"), dugme().textContent]).toEqual([t("kabuk.cikis.tumHesaplar"), t("kabuk.cikis.tumHesaplar")]);
  await s.sok();
  s = new Sahne();
  mockHesaplar = ["sahip@ornek.com"];
  await ekran();
  expect([dugme().getAttribute("aria-label"), dugme().textContent]).toEqual([t("kabuk.cikis.etiket"), t("kabuk.cikis.etiket")]);
});

it("KARŞIT: veteriner ve araştırma Ayarlar'ında çıkış YOK (profil menüsünde)", async () => {
  mockKip = { isExpert: true, isResearcher: false };
  await ekran();
  expect(cikis()).toBeNull();
  await s.sok();
  s = new Sahne();
  mockKip = { isExpert: false, isResearcher: true };
  await ekran();
  expect(cikis()).toBeNull();
});
