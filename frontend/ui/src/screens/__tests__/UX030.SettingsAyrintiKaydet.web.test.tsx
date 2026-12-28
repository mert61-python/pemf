/**
 * @jest-environment jsdom
 */
/**
 * UX-030 (LİSTE-243-TAMAM, E:G5b-5) — Ayarlar'da "Geliştirici modülleri — Satılan üründe kapalı kalmalıdır", "Cihaz kimliği: 1e3473d5…" ve
 * ne kaydettiği belirsiz "Ayarları Kaydet" günlük ekrandaydı. Kural: geliştirici kartı YALNIZ "Servis (kurulumu yapan)" bölümünde (B5);
 * cihaz kimliği "Ayrıntı" altında katlı (kopyalama aynen); kaydet düğmesi neyi kaydettiğini söyler ("Adresi kaydet" — telefonda, SHP-7).
 * GERÇEK: SettingsScreen, apiClient, config, i18n. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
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
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { bilgisayarPenceresi, herBolumde } from "./ayarlarAparati";

beforeEach(bilgisayarPenceresi);

const t = (k: string) => i18n.t(k as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "1e3473d5-cihaz" } : {};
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

it("KRİTİK UX-030: 'Geliştirici modülleri' YALNIZ Servis bölümünde — öteki bölümlerin hiçbirinde yok", async () => {
  await ekran();
  const nerede: string[] = [];
  await herBolumde(s, (b) => { if (s.metin().includes(t("ayarlar.gelistiriciModulleri.baslik"))) nerede.push(b); });
  expect(nerede).toEqual(["ayar-bolum-servis"]);
});

it("KRİTİK UX-030: cihaz kimliği bağlantı bölümünde KATLI ('Ayrıntı'); açılınca görünür, yeniden katlanır; kod hep görünür", async () => {
  await ekran();
  await s.testIdTikla("ayar-bolum-baglanti");
  expect(s.metin()).toContain("AB12CD34");
  expect(s.metin()).not.toContain("1e3473d5-cihaz");
  const d = s.etiket(t("ayarlar.eslestirme.ayrinti"));
  expect(d.getAttribute("aria-expanded")).toBe("false");
  await s.testIdTikla("eslestirme-ayrinti");
  expect(s.metin()).toContain("1e3473d5-cihaz");
  expect(s.etiket(t("ayarlar.eslestirme.ayrinti")).getAttribute("aria-expanded")).toBe("true");
  laterPress();
  await s.testIdTikla("eslestirme-ayrinti");
  expect(s.metin()).not.toContain("1e3473d5-cihaz");
});

it("UX-030: 'Ayarları Kaydet' (neyi kaydettiği belirsiz) Ayarlar'ın hiçbir bölümünde yok", async () => {
  await ekran();
  const m: string[] = [];
  await herBolumde(s, () => m.push(s.metin()));
  expect(m.join("\n")).not.toContain("Ayarları Kaydet");
  expect(t("ayarlar.baglanti.adresiKaydet")).toBe("Adresi kaydet");
});
