/**
 * @jest-environment jsdom
 */
/**
 * UX-057 (LİSTE-243-TAMAM, E:G5b-5; taslak `ux3\png\ayarlar-ideal-2` "ev sahibi cihaz görmez") — Ev Sahibi Ayarlar'ı cihaz doluydu (×4,5
 * ekran): mDNS, IP, eşleştirme kodu, "Cihaz kimliği", "Eşleşmiş cihazlar … ACİL DURDUR", "Cihaza Bağlan", "Geliştirici modülleri".
 * Kural: Dil · Hesabım · Hayvanlarım · (Bildirimler) · Hakkında; cihaz öğelerinin HİÇBİRİ yok. "Hayvanlarım" Hayvanlarım ekranına geçer.
 * Telefon eşleştirmesi kaybolmaz: kabuk bağlantı bandı → eşleştirme rehberi (AppShell — burada sınanmaz, KARŞIT notu).
 * GERÇEK: SettingsScreen, AyarBolumListesi, access.ts, apiClient, i18n. Sahte: fetch, bağlamlar (gezinme casusu).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip: { isExpert: boolean; isResearcher: boolean; userMode?: string | null } = { isExpert: false, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "sahip@ornek.com", profile: { first_name: "Ece" } } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: { espEtkin: true } }) }));
const mockGit = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockGit, selectedPatient: null, setSelectedPatient: jest.fn() }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { tumBolumlerMetni } from "./ayarlarAparati";

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: false, isResearcher: false };
  mockGit.mockClear();
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-kimligi-1" }
      : yol === "/auth/eslesmis-cihazlar" ? { cihazlar: [] } : {};
    const metin = JSON.stringify(veri);
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen />);
  await s.bosalt(10);
}
const liste = () => (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
  .filter((e) => e.getAttribute("data-testid") !== "ayar-bolum-listesi").map((e) => e.textContent);
const CIHAZ = () => [
  "AB12CD34", "cihaz-kimligi-1", t("ayarlar.eslestirme.baslik"), t("ayarlar.eslesmisCihazlar.baslik"), t("ayarlar.eslestirme.baglan"),
  t("ayarlar.gelistiriciModulleri.baslik"), t("ayarlar.bakim.selfTestDugme"), t("ayarlar.uzakErisim.baslik"),
];

it("KRİTİK UX-057: Ev Sahibi Ayarlar'ı Dil · Hesabım · Hayvanlarım · Hakkında; HİÇBİR bölümde cihaz öğesi yok (ESP etkin, cihaz ekranında bile)", async () => {
  await ekran();
  expect(liste()).toEqual(["Dil", "Hesabım", "Hayvanlarım", "Hakkında"]);
  const m = await tumBolumlerMetni(s);
  expect(CIHAZ().filter((c) => m.includes(c))).toEqual([]);
  expect(m).toContain(t("ayarlar.hakkinda.baslik"));
});

it("KRİTİK UX-057: 'Hayvanlarım' satırı Hayvanlarım ekranına geçer (Ayarlar içinde boş bölüm açmaz)", async () => {
  await ekran();
  const once = document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid");
  await s.testIdTikla("ayar-bolum-hayvanlarim");
  expect(mockGit).toHaveBeenCalledWith("patients");
  expect(document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid")).toBe(once);
});

it("derin bağlantı 'hayvanlarim' istenirse Ayarlar İLK SEÇİLEBİLİR bölümü açar (boş içerik çizilmez)", async () => {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu="hayvanlarim" />);
  await s.bosalt(10);
  expect(document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid")).toBe("ayar-bolumu-dil");
  expect(mockGit).not.toHaveBeenCalled();
});

it("KARŞIT: veteriner Ayarlar'ında bağlantı bölümü ve 'Hayvanlarım' geçişi yok değişmedi — uzman sırası AYNEN", async () => {
  mockKip = { isExpert: true, isResearcher: false };
  await ekran();
  expect(liste()).toEqual(["Hesap ve klinik", "Telefonlar", "Dil", "Yedek ve veri saklama", "Hakkında", "Servis (kurulumu yapan)"]);
});

it("profil SEÇİLMEDEN (userMode null) bağlantı bölümü KALIR — eşleştirme profil seçiminden önce gerekebilir", async () => {
  mockKip = { isExpert: false, isResearcher: false, userMode: null };
  await ekran();
  expect(liste()).toEqual(["Hesabım", "Telefonlar", "Dil", "Hakkında"]);
});

// INC-E-34 (3) (Y679, E-G5b-5 PUI-6): UX-057'den beri ev sahibinin Ayarlar'ında cihaz bölümü yok; üst satır yine de "cihaz bağlantı ayarları"
// vaat ediyordu. Alt başlık profile göre: ev sahibinde cihazsız metin; bağlantı bölümü olan profillerde (uzman / profilsiz) eskisi AYNEN.
it("KRİTİK INC-E-34 (3): ev sahibinde alt başlık cihaz bağlantısı VAAT ETMEZ; veteriner ve profilsizde eski metin aynen", async () => {
  await ekran();
  expect(s.metin()).not.toContain(t("ayarlar.altBaslik"));
  expect(s.metin()).toContain(t("ayarlar.altBaslikEvSahibi"));
  expect(t("ayarlar.altBaslikEvSahibi")).not.toMatch(/cihaz|bağlantı/i);
  for (const kip of [{ isExpert: true, isResearcher: false }, { isExpert: false, isResearcher: false, userMode: null }]) {
    await s.sok();
    s = new Sahne();
    mockKip = kip;
    await ekran();
    expect(s.metin()).toContain(t("ayarlar.altBaslik"));
    expect(s.metin()).not.toContain(t("ayarlar.altBaslikEvSahibi"));
  }
});
