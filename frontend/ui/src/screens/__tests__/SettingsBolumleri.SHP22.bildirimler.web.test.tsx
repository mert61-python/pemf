/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a2) — Ayarlar › Bildirimler: bölüm YALNIZ bildirim gösterebilen kurulumda (Android uygulaması) ve bu profil bir bildirim
 * alıyorsa listede; içinde izin kartı + tercih anahtarları. Bilgisayarda / tarayıcıda boş bölüm yok.
 * GERÇEK: SettingsScreen, AyarBolumListesi, access.ts, BildirimIzinKarti, BildirimlerKarti, tercihler, i18n. Sahte: fetch, bağlamlar, paket.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip: Record<string, unknown> = {};
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com", profile: { first_name: "Ada" } } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => ({ contentWidth: 1000 }) }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => false }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});
let mockPaket: Record<string, unknown> | null = null;
jest.mock("@/services/bildirimKoprusu", () => ({
  ...jest.requireActual("@/services/bildirimKoprusu"),
  expoBildirimModulu: () => mockPaket,
}));

import React from "react";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { AppNavProvider, useAppNav } from "@/context/AppNavContext";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";

const PAKET = { getPermissionsAsync: async () => ({ granted: false, status: "undetermined" }) };
const VETERINER = { userMode: "veterinarian", isExpert: true, isResearcher: false };
let s: Sahne;
beforeEach(() => {
  mockKip = VETERINER;
  mockPaket = PAKET;
  (global as unknown as { fetch: unknown }).fetch = jest.fn(() =>
    Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) }));
  s = new Sahne();
});
afterEach(() => s.sok());

async function ekran(props: React.ComponentProps<typeof SettingsScreen> = {}) {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen {...props} />);
  await s.bosalt(10);
}
const ogeler = () => (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
  .map((e) => e.getAttribute("data-testid")).filter((k) => k !== "ayar-bolum-listesi");
const satirlar = () => (Array.from(document.querySelectorAll('[data-testid^="bildirim-tercih-"]')) as HTMLElement[])
  .map((e) => e.getAttribute("data-testid"));

it("KRİTİK: Android uygulamasında veteriner bölümü görür; içinde izin nedeni + dört tercih; öteki bölümün içeriği yok", async () => {
  await ekran();
  expect(ogeler()).toContain("ayar-bolum-bildirimler");
  expect(satirlar()).toEqual([]);
  await s.testIdTikla("ayar-bolum-bildirimler");
  await s.bosalt(10);
  expect(document.querySelector('[data-testid="ayar-bolumu-bildirimler"]')).not.toBeNull();
  expect(satirlar()).toEqual(["guvenlik", "seans", "ikiDakika", "bilgi"].map((k) => `bildirim-tercih-${k}`));
  expect(s.metin()).toContain("Bildirimlerde hasta adı yer almaz");
  expect(s.metin()).not.toContain("Farklı Bir Profile Geçiş Yap");
});

it("KRİTİK: bildirim gösterilemeyen kurulumda (bilgisayar / tarayıcı) bölüm listede YOK; istenirse ilk bölüm açılır", async () => {
  mockPaket = null;
  await ekran({ baslangicBolumu: "bildirimler" });
  expect(ogeler()).not.toContain("ayar-bolum-bildirimler");
  expect(satirlar()).toEqual([]);
});

it("ev sahibi yalnız kendi bildirimini görür", async () => {
  mockKip = { userMode: "pet_owner", isExpert: false, isResearcher: false };
  await ekran({ baslangicBolumu: "bildirimler" });
  expect(satirlar()).toEqual(["bildirim-tercih-bilgi"]);
  await s.bosalt(10);
  expect(s.metin()).toContain("kedinizin adı"); // DA-31: izin kartı ev sahibinin metniyle — veterinerin seans / hasta anlatan metni değil
  expect(s.metin()).not.toContain("Bildirimlerde hasta adı");
});

it("profil seçilmemişse bölüm yok (hiçbir bildirim gitmez)", async () => {
  mockKip = { userMode: null, isExpert: false, isResearcher: false };
  await ekran({ baslangicBolumu: "bildirimler" });
  expect(ogeler()).not.toContain("ayar-bolum-bildirimler");
});

it("KRİTİK (DA-26): bildirimden gelen bölüm isteği Ayarlar'ı O bölümde açar ve bir kez kullanılır; sonraki açılış ilk bölüm", async () => {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  let nav: ReturnType<typeof useAppNav>;
  let goster: (acik: boolean) => void = () => undefined;
  function Ust() {
    nav = useAppNav();
    const [acik, setAcik] = React.useState(false);
    goster = setAcik;
    return acik ? <SettingsScreen /> : null;
  }
  const degistir = async (acik: boolean) => {
    await React.act(async () => goster(acik));
    await s.bosalt(10);
  };
  await s.ciz(<AppNavProvider navigateTo={jest.fn()}><Ust /></AppNavProvider>);
  nav!.ayarBolumuIste!("baglanti");
  await degistir(true);
  expect(document.querySelector('[data-testid="ayar-bolumu-baglanti"]')).not.toBeNull();
  expect(nav!.ayarBolumuIstegiOku!()).toBeNull();
  await degistir(false);
  await degistir(true);
  expect(document.querySelector('[data-testid="ayar-bolumu-hesap"]')).not.toBeNull();
});
