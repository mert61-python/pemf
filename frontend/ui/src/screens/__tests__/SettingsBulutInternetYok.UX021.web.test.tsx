/**
 * @jest-environment jsdom
 */
/**
 * UX-021 (LİSTE-243-TAMAM, E:G5b-5) — internet yokken Ayarlar "⚠ Cihazın bulut kaydı şu an güncellenemiyor (ağ ya da sunucu hatası) …
 * destek ekibine bildirin" diyordu → veteriner arıza sandı. Sunucu iki durumu da `cloudRegistry: "error"` diye yayınlar; internetin
 * kendisi `/api/gateway/status` → `networkOnline` (+ ölçülmediyse `internetBilinmiyor`). Kural: `error` + ÖLÇÜLMÜŞ internet yokluğu →
 * gri BİLGİ "İnternet yok — uzaktan erişim internet gelince güncellenir."; internet varken / ölçülmemişken eski uyarı AYNEN;
 * kalıcı arızalar (`secret_mismatch`) internetten bağımsız HATA kalır.
 * GEÇ GELEN VERİ (S-242.5): iki yanıt ayrı uçlardan, HER SIRADA gelebilir → rozet her atamada yeniden hesaplanır (sıra testleri).
 * GERÇEK: SettingsScreen, apiClient, config, i18n, bulutKayit. Sahte: fetch (ertelenebilir yanıtlar), bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: false }),
}));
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
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { bilgisayarPenceresi } from "./ayarlarAparati";

beforeEach(bilgisayarPenceresi);

const INTERNET_YOK = "İnternet yok — uzaktan erişim internet gelince güncellenir.";
const ARIZA = "Cihazın bulut kaydı şu an güncellenemiyor";

type Yanit = Record<string, unknown>;
let s: Sahne;
let saglik: Yanit;
let gecit: Yanit;
/** Yol → bekletilen yanıtı serbest bırakan işlev (yalnız `ertele` listesindeki yollar bekletilir). */
let serbest: Record<string, () => void>;
let ertele: string[];
let gecitHatasi: boolean;

beforeEach(() => {
  saglik = { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-1", cloudRegistry: "error" };
  gecit = { networkOnline: false, internetBilinmiyor: false };
  serbest = {};
  ertele = [];
  gecitHatasi = false;
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/health" ? saglik : yol === "/gateway/status" ? gecit : {};
    const yanit = () => {
      const metin = JSON.stringify(veri);
      return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) };
    };
    if (ertele.includes(yol)) return new Promise((coz) => { serbest[yol] = () => coz(yanit()); });
    if (yol === "/gateway/status" && gecitHatasi) {
      return Promise.resolve({ ok: false, status: 500, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}) });
    }
    return Promise.resolve(yanit());
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  // B5 (E:G5b-5): Ayarlar bölümlü — bu dosyanın sınadığı kart "baglanti" bölümünde (derin bağlantı `baslangicBolumu`).
  await s.ciz(<SettingsScreen baslangicBolumu="baglanti" />);
  await s.bosalt(10);
}
// Yoksa "" (null değil): `toContain` iddiası assert ile düşer — mutant "ölçülemedi"ye kaçmaz.
const rozet = (seviye: string) => document.querySelector(`[data-testid="bulut-kayit-${seviye}"]`)?.textContent ?? "";

it("KRİTİK UX-021: bulut kaydı hata + internet ÖLÇÜLMÜŞ yok → gri bilgi; 'destek ekibine bildirin' uyarısı YOK", async () => {
  await ekran();
  expect(rozet("bilgi")).toBe(INTERNET_YOK);
  expect(rozet("uyari")).toBe("");
  expect(s.metin()).not.toContain(ARIZA);
  expect(s.metin()).not.toContain("⚠️");
});

it("KARŞIT: internet VARKEN aynı hata arıza uyarısı olarak kalır (sunucu hatası gizlenmez)", async () => {
  gecit = { networkOnline: true, internetBilinmiyor: false };
  await ekran();
  expect(rozet("uyari")).toContain(ARIZA);
  expect(rozet("bilgi")).toBe("");
});

it("KARŞIT: internet ÖLÇÜLMEDİYSE (internetBilinmiyor) 'internet yok' denmez — uyarı aynen", async () => {
  gecit = { networkOnline: false, internetBilinmiyor: true };
  await ekran();
  expect(rozet("uyari")).toContain(ARIZA);
  expect(rozet("bilgi")).toBe("");
});

it("KARŞIT: ağ durumu okunamazsa (uç yanıtsız / alan yok) uyarı aynen", async () => {
  gecit = {};
  await ekran();
  expect(rozet("uyari")).toContain(ARIZA);
  expect(rozet("bilgi")).toBe("");
});

it("KARŞIT: ağ durumu ucu HATA dönerse (500 → yanıt yok) 'internet yok' denmez — uyarı aynen", async () => {
  gecitHatasi = true;
  await ekran();
  expect(rozet("uyari")).toContain(ARIZA);
  expect(rozet("bilgi")).toBe("");
});

it("SIRA: ekran ağ durumu gelmeden KAPANIRSA geç yanıt sökülmüş ekrana yazılmaz (React uyarısı / çökme yok)", async () => {
  ertele = ["/gateway/status"];
  const hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
  await ekran();
  await s.sok();
  serbest["/gateway/status"]();
  await new Promise((r) => setTimeout(r, 0));
  expect(hata.mock.calls.filter((c) => /unmounted|act\(/.test(String(c[0])))).toEqual([]);
  hata.mockRestore();
  s = new Sahne(); // afterEach için temiz sahne
});

it("KARŞIT: kalıcı arıza (secret_mismatch) internet yokken de HATA — internet gelince düzelmez", async () => {
  saglik = { ...saglik, cloudRegistry: "secret_mismatch" };
  await ekran();
  expect(rozet("hata")).toContain("başka bir güvenlik anahtarıyla");
  expect(rozet("bilgi")).toBe("");
});

it("KRİTİK SIRA (geç gelen veri): ağ durumu sağlık yanıtından SONRA gelir → uyarı bilgiye döner", async () => {
  ertele = ["/gateway/status"];
  await ekran();
  expect(rozet("uyari")).toContain(ARIZA); // henüz internet ölçüsü yok → eski davranış
  serbest["/gateway/status"]();
  await s.bosalt(10);
  expect(rozet("bilgi")).toBe(INTERNET_YOK);
  expect(rozet("uyari")).toBe("");
});

it("KRİTİK SIRA (geç gelen veri): sağlık yanıtı ağ durumundan SONRA gelir → bilgi o anda çizilir", async () => {
  ertele = ["/health"];
  await ekran();
  expect(rozet("bilgi")).toBe("");
  expect(rozet("uyari")).toBe("");
  serbest["/health"]();
  await s.bosalt(10);
  expect(rozet("bilgi")).toBe(INTERNET_YOK);
});
