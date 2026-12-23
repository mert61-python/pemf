/**
 * @jest-environment jsdom
 */
/**
 * INC-E-29 (Y660, `inceleme\B-G5b-3b.md` XS-1 — ORTA) — iki şerit "Servis"i iki ayrı yer kurmuştu: Ayarlar'da "Servis (kurulumu yapan)"
 * bölümü (E) ve AI Pro › Kabin kalibrasyonu kartından açılan kabin servisi penceresi (B). KARAR: pencere B'de KALIR; Ayarlar › Servis'teki
 * "Kabin servisi" yalnız YÖNLENDİRİR — "AI Pro › Kabin kalibrasyonu › Servis" metni + Kontrol'ü AI Pro sekmesinde açan düğme; içerik
 * kopyalanmaz. TR + EN.
 * GERÇEK: SettingsScreen, kontrolHafizasi yazıcısı, i18n. Sahte: fetch, bağlamlar (gezinme casusu + Kontrol belleği).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip = { isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true }) }));
const mockGit = jest.fn();
const mockBellek: { current: Record<string, unknown> } = { current: {} };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: mockGit, selectedPatient: null, setSelectedPatient: jest.fn(), kontrolHafizasi: mockBellek }),
}));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => true }));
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
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { tumBolumlerMetni } from "./ayarlarAparati";

const t = (k: string) => i18n.t(k as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: true, isResearcher: false };
  mockGit.mockClear();
  mockBellek.current = { sekme: "manual" };
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}),
  }));
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

async function ekran(bolum: "servis" | "hesap" = "servis") {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu={bolum} />);
  await s.bosalt(10);
}

it("KRİTİK INC-E-29: Servis bölümünde 'Kabin servisi' YÖNLENDİRİR — yol metni + düğme Kontrol'ü AI Pro sekmesinde açar", async () => {
  await ekran();
  expect(s.metin()).toContain("Kabin servisi");
  expect(s.metin()).toContain("AI Pro › Kabin kalibrasyonu › Servis");
  await s.testIdTikla("servis-kabin-git");
  expect(mockBellek.current.sekme).toBe("aipro");
  expect(mockGit).toHaveBeenCalledWith("control");
});

it("KRİTİK: kabin servisi İÇERİĞİ Ayarlar'a kopyalanmaz — kabin kalibrasyonu kartı / paket / kamera seçimi hiçbir bölümde yok (Y190)", async () => {
  await ekran("hesap");
  const m = await tumBolumlerMetni(s);
  // kartın KENDİ içeriği (başlığı yönlendirme yolunda geçer — o sayılmaz)
  for (const yok of ["Alan kalibrasyonu yok", "Alan kalibrasyonu: var", "Kabin kamerası", "Kameraları tara"]) expect([yok, m.includes(yok)]).toEqual([yok, false]);
  expect(m.split("Kabin servisi").length - 1).toBe(1); // tek satır (yönlendirme), servis bölümünde
});

it("araştırmada da yönlendirme VAR; Ev Sahibi'nde Servis bölümü yok", async () => {
  mockKip = { isExpert: false, isResearcher: true };
  await ekran();
  expect(document.querySelector('[data-testid="servis-kabin-git"]')).not.toBeNull();
  await s.sok();
  s = new Sahne();
  mockKip = { isExpert: false, isResearcher: false };
  await ekran("hesap");
  expect((await tumBolumlerMetni(s)).includes("Kabin servisi")).toBe(false);
});

it("EN: 'Cabin service' · 'AI Pro › Cabin calibration › Service' · 'Open AI Pro'", async () => {
  __bayrakTestiAyarla(true);
  await i18n.changeLanguage("en");
  await ekran();
  expect(s.metin()).toContain("Cabin service");
  expect(s.metin()).toContain("AI Pro › Cabin calibration › Service");
  expect(s.metin()).toContain("Open AI Pro");
});
