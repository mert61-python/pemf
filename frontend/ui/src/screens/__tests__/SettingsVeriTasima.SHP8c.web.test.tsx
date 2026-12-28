/**
 * @jest-environment jsdom
 */
/**
 * SHP-8 (c) (sahip Y549, 21-12: "burası da kalabalık") — Ayarlar "Veri Taşıma" kartı: açıklama + parola uyarısı + iki düğme + SİLER uyarısı
 * hep açıktı. Kural: ekranda TEK SATIR "Yedek al / geri yükle"; açıklama + SİLER uyarısı AÇILAN PENCEREDE (düğmeler ve kolları AYNEN —
 * D2.E01 / D2.E03 / D2-3.5 testleri pencereyi açarak koşar). Pencere "Kapat" ya da geri / Esc ile kapanır.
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

import React, { act } from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { bilgisayarPenceresi, tasimaPenceresiniAc } from "./ayarlarAparati";

beforeEach(bilgisayarPenceresi);

const t = (k: string) => i18n.t(k as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}),
  }));
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu="yedek" />);
  await s.bosalt(10);
}
const PENCERE = () => [
  t("ayarlar.veriTasima.baslik"), t("ayarlar.veriTasima.aciklama"), t("ayarlar.veriTasima.parolaUyarisi"),
  t("ayarlar.veriTasima.geriYukleUyari"),
];
const gorunen = () => PENCERE().filter((m) => s.metin().includes(m));

const perde = () => document.querySelector('[data-testid="veri-tasima"]');

it("KRİTİK SHP-8 c (tasarım s. 67): ekranda tek satır ve iki düğme; açıklama, parola / SİLER uyarısı ve geri yüklemenin kendisi pencere açılana dek YOK", async () => {
  await ekran();
  expect(s.metin()).toContain("Yedek al / geri yükle");
  expect([gorunen(), perde()]).toEqual([[], null]);
  expect(s.varMi(t("ayarlar.veriTasima.geriYukleEtiketi"))).toBe(false); // dosya seçtiren düğme yalnız uyarının altında
  expect(s.varMi(t("ayarlar.veriTasima.disaAktarEtiketi"))).toBe(true);
});

it("KRİTİK: satıra dokununca pencere açılır — açıklama, parola uyarısı, geri yükleme düğmesi ve SİLER uyarısı; 'Kapat' kapatır", async () => {
  await ekran();
  await tasimaPenceresiniAc(s);
  expect(gorunen()).toEqual(PENCERE());
  expect(s.varMi(t("ayarlar.veriTasima.disaAktarEtiketi"))).toBe(true);
  expect(s.varMi(t("ayarlar.veriTasima.geriYukleEtiketi"))).toBe(true);
  await s.testIdTikla("veri-tasima-kapat");
  await s.bosalt(3);
  expect(gorunen()).toEqual([]);
});

it("pencere geri tuşu / Esc ile de kapanır (onRequestClose)", async () => {
  await ekran();
  await tasimaPenceresiniAc(s);
  expect(gorunen()).toEqual(PENCERE());
  await act(async () => { document.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true })); });
  await s.bosalt(3);
  expect(gorunen()).toEqual([]);
});
