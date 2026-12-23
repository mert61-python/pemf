/**
 * @jest-environment jsdom
 */
/**
 * SHP-13 h (Ayarlar kolu, E:G5b-5) — "BÜTÜN BOYUTLAR: dokunma hedefi < 40 px … Ayarlar düğmeleri 37": Ayarlar'daki düğme stillerinin
 * (`btnOutline` · `btnPrimary` · `autoBtn` · `testBtn` · kopyalama satırları) hiçbiri ölçekle küçülmeyen tabanı taşımıyordu; 320 px
 * telefonda 31–37 px. UX-076 / UX-020: Hesap kartındaki "Düzenle" bağlantısı 48 × 15 px → ≥ 44 px DÜĞME.
 * SHP-14 f: "Geliştirici modülleri" kartı alt boşluksuzdu → altındaki kartla (Hakkında) bitişikti.
 * Kural: ekrandaki HER dokunulabilir öğe `touch.min` (≥ 44 px) yükseklik tabanında. GERÇEK: SettingsScreen, apiClient, config, i18n.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ session: { email: "dr@klinik.com", profile: { first_name: "Ada", last_name: "Demir", clinic_name: "Pati" } } }),
}));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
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
import { View } from "react-native";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { GelistiriciModulleriKarti } from "@/components/domain/GelistiriciModulleriKarti";
import { serviceConfig } from "@/services/config";
import { spacing, touch } from "@/theme/tokens";
import { Sahne } from "../../context/__tests__/operatorAparati";
import BEKLEYEN from "./__fixtures__/retentionOnaysizBekleyen.F235.json";

let s: Sahne;
beforeEach(() => {
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const yontem = (init?.method || "GET").toUpperCase();
    const veri =
      yol === "/settings/retention" && yontem === "GET" ? BEKLEYEN.govde
      : yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-kimligi-1234567890" }
      : yol === "/moduller" ? { moduller: [], gorunur: false }
      : {};
    const metin = JSON.stringify(veri);
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

/** RN-web dokunulabilirleri (`TouchableOpacity` / `Pressable`) odaklanabilir DIV olarak çizer. */
const dokunulabilirler = () =>
  (Array.from(document.querySelectorAll('div[tabindex="0"]')) as HTMLElement[]).filter((e) => e.getAttribute("role") !== "switch");
const ad = (e: HTMLElement) => e.getAttribute("aria-label") || (e.textContent || "").trim().slice(0, 40);

it("KRİTİK SHP-13 h: Ayarlar'daki HER dokunulabilir öğe ≥ touch.min (44 px) yükseklik tabanında", async () => {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen />);
  await s.bosalt(10);
  const hepsi = dokunulabilirler();
  expect(hepsi.length).toBeGreaterThanOrEqual(8); // ARA DOĞRULAMA: profil · Düzenle · kopyala ×2 · bağlan · tara · test · kaydet · bakım …
  const kucuk = hepsi.filter((e) => !(parseFloat(window.getComputedStyle(e).minHeight) >= touch.min)).map(ad);
  expect(kucuk).toEqual([]);
});

it("KRİTİK UX-076 / UX-020: Hesap kartının 'Düzenle'si ≥ 44 px düğme (eskiden 48 × 15 px metin bağlantısı)", async () => {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen />);
  await s.bosalt(10);
  const d = s.etiket(i18n.t("ayarlar.hesap.duzenleEtiketi"));
  expect(d.getAttribute("role")).toBe("button");
  expect(parseFloat(window.getComputedStyle(d).minHeight)).toBeGreaterThanOrEqual(44);
  expect(parseFloat(window.getComputedStyle(d).minWidth)).toBeGreaterThanOrEqual(44);
});

it("SHP-14 f: 'Geliştirici modülleri' kartının altında öteki kartlarla AYNI boşluk (bitişik değil)", async () => {
  await s.ciz(<View testID="sar"><GelistiriciModulleriKarti /></View>);
  await s.bosalt(5);
  const kart = document.querySelector('[data-testid="sar"]')!.firstElementChild as HTMLElement;
  expect(parseFloat(window.getComputedStyle(kart).marginBottom)).toBe(spacing.md);
});
