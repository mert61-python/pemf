/**
 * @jest-environment jsdom
 */
/**
 * SHP-8 (a) (sahip Y549, 21-12 ekran görüntüsü: "burası da kalabalık") — Ayarlar "Donanım Bakım ve Servis" kartı KALKAR: "Donanım
 * Self-Test" yalnız ESP bobinlerine gider (STM dinlemez; ESP sahada kapalı) → hiçbir şey yapmadan "Self-Test komutu donanıma gönderildi"
 * diyordu (yalancı güvence); "Tüm PWM Sinyallerini Sıfırla" ACİL DURDUR'un zayıf eşi. Uçlar + ESP kodu SİLİNMEZ; self-test YALNIZ
 * `espEtkin` iken (Servis bölümünde, söküm kapısı + onay AYNEN).
 * GEÇ GELEN VERİ (S-242.5): `espEtkin` canlı veriden (WS / yoklama) SONRA gelir → düğme her atamada yeniden türetilir (sıra testi).
 * GERÇEK: SettingsScreen, apiClient, config, i18n. Sahte: fetch, bağlamlar (canlı veri ABONELİKLİ sahte — anlık görüntü değişince çizer).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null }) }));
let mockSnap: { espEtkin?: boolean } = { espEtkin: false };
const mockDinleyiciler = new Set<() => void>();
jest.mock("@/context/LiveDataContext", () => {
  const R = require("react");
  return {
    useLiveData: () => {
      const snapshot = R.useSyncExternalStore(
        (f: () => void) => { mockDinleyiciler.add(f); return () => mockDinleyiciler.delete(f); },
        () => mockSnap,
      );
      return { reconnect: jest.fn(), wsConnected: true, snapshot };
    },
  };
});
let mockSokumIzni = true;
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => async () => mockSokumIzni }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
let mockOnay = true;
jest.mock("@/services/apiClient", () => {
  const gercek = jest.requireActual("@/services/apiClient");
  return { ...gercek, platformConfirm: jest.fn(async () => mockOnay) };
});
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
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { bilgisayarPenceresi, herBolumde, tumBolumlerMetni } from "./ayarlarAparati";

beforeEach(bilgisayarPenceresi);

const t = (k: string) => i18n.t(k as never) as unknown as string;
let s: Sahne;
let istekler: { yol: string; yontem: string }[];
let selfTestYaniti: unknown;
beforeEach(() => {
  mockSnap = { espEtkin: false };
  mockSokumIzni = true;
  mockOnay = true;
  mockToast.mockClear();
  istekler = [];
  selfTestYaniti = { status: "success" };
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const yontem = (init?.method || "GET").toUpperCase();
    istekler.push({ yol, yontem });
    const veri = yol === "/hardware/selftest" ? selfTestYaniti : {};
    const metin = JSON.stringify(veri);
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran(bolum: "servis" | "hesap" = "servis") {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu={bolum} />);
  await s.bosalt(10);
}
const yayinla = async (snap: { espEtkin?: boolean }) => {
  mockSnap = snap;
  await act(async () => { mockDinleyiciler.forEach((f) => f()); });
  await s.bosalt(3);
};
const selfTestVar = () => s.metin().includes(t("ayarlar.bakim.selfTestDugme"));

it("KRİTİK SHP-8 a: ESP KAPALIYKEN Ayarlar'ın HİÇBİR bölümünde bakım kartı / self-test YOK; PWM sıfırla YALNIZ Servis'te (kritik liste — K-e)", async () => {
  await ekran("hesap");
  const m = await tumBolumlerMetni(s);
  // Eski bakım kartının başlığı / açıklaması katalogdan da silindi (INC-D-55; geri gelmesini ölü anahtar kapısı yakalar)
  expect(m.includes(t("ayarlar.bakim.selfTestDugme"))).toBe(false);
  const nerede: string[] = [];
  await herBolumde(s, (b) => { if (s.metin().includes(t("ayarlar.bakim.pwmBaslik"))) nerede.push(b); });
  expect(nerede).toEqual(["ayar-bolum-servis"]);
});

it("KRİTİK SHP-8 a: ESP etkinken self-test Servis'te; söküm kapısı + onay → POST /hardware/selftest; bakım kartı başlığı YOK", async () => {
  mockSnap = { espEtkin: true };
  await ekran();
  expect(selfTestVar()).toBe(true);
  await s.metneTikla(t("ayarlar.bakim.selfTestDugme"));
  await s.bosalt(5);
  expect(istekler.filter((i) => i.yol === "/hardware/selftest" && i.yontem === "POST")).toHaveLength(1);
  expect(mockToast).toHaveBeenCalledWith(t("ayarlar.bakim.selfTestGonderildi"), "success");
});

it("KRİTİK: seans sürüyorsa (söküm kapısı reddi) ya da onay reddedilirse istek GİTMEZ; sunucu başarısızsa 'gönderilemedi'", async () => {
  mockSnap = { espEtkin: true };
  await ekran();
  mockSokumIzni = false;
  await s.metneTikla(t("ayarlar.bakim.selfTestDugme"));
  mockSokumIzni = true;
  mockOnay = false;
  laterPress();
  await s.metneTikla(t("ayarlar.bakim.selfTestDugme"));
  await s.bosalt(5);
  expect(istekler.filter((i) => i.yol === "/hardware/selftest")).toEqual([]);
  mockOnay = true;
  selfTestYaniti = { status: "error" };
  laterPress();
  await s.metneTikla(t("ayarlar.bakim.selfTestDugme"));
  await s.bosalt(5);
  expect(mockToast).toHaveBeenCalledWith(t("ayarlar.bakim.selfTestGonderilemedi"), "error");
});

it("KRİTİK SIRA (geç gelen veri): ESP bilgisi ekran açıldıktan SONRA gelir → self-test belirir; ESP kapanınca kaybolur", async () => {
  mockSnap = {};
  await ekran();
  expect(selfTestVar()).toBe(false); // henüz ölçü yok → gösterme
  await yayinla({ espEtkin: true });
  expect(selfTestVar()).toBe(true);
  await yayinla({ espEtkin: false });
  expect(selfTestVar()).toBe(false);
});
