/**
 * @jest-environment jsdom
 */
/**
 * SHP-7 (sahip 21-12 "burada gereksiz kalabalık ne var, kaldıralım"; bilgisayar / telefon ayrımı onaylı) — Ayarlar › bağlantı bölümü.
 * CİHAZIN KENDİ EKRANINDA (`backendBuMakinede()`): "Uzak cihaza bağlan" kutusu + "Cihaza Bağlan", "Ağı Yeniden Tara", "Manuel Sunucu
 * Adresi" + "Bağlantıyı Test Et" + açıklaması HEPSİ kalkar (web kolunda tarama ve test yalnız kendi adresini yokluyordu, yazılan adres
 * KULLANILMIYORDU). Kalır: eşleştirme kodu + Eşleşmiş cihazlar. TARAYICIDAN UZAKTAN ERİŞİMDE tarama + elle adres de kalkar (kod girişi
 * kalır). Telefon kolu `SettingsBaglanti.SHP7.native.test.tsx`.
 * GERÇEK: SettingsScreen, EslesmisCihazlarKarti, apiClient, i18n. Sahte: fetch, bağlamlar, `backendBuMakinede`.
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
let mockYerel = true;
let mockCode: string | undefined;
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => mockYerel }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React, { act } from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { pairingQrMatrix } from "@/utils/pairingQr";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { bilgisayarPenceresi } from "./ayarlarAparati";

beforeEach(bilgisayarPenceresi);

const t = (k: string) => i18n.t(k as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  mockYerel = true;
  mockCode = undefined;
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-1" }
      : yol === "/auth/eslesmis-cihazlar" ? { cihazlar: [], kod: mockCode } : {};
    const metin = JSON.stringify(veri);
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ekran() {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu="baglanti" />);
  await s.bosalt(10);
}
const KALKAN = () => [
  t("ayarlar.eslestirme.uzakBaglanBaslik"), t("ayarlar.eslestirme.baglan"), t("ayarlar.baglanti.yenidenTara"),
  t("ayarlar.baglanti.manuelBaslik"), t("ayarlar.baglanti.testEt"), t("ayarlar.baglanti.manuelAciklama"), t("ayarlar.baglanti.adresiKaydet"),
  t("ayarlar.baglanti.gelismis"),
];

it("KRİTİK SHP-7: cihazın KENDİ ekranında kalan yalnız eşleştirme kodu + Eşleşmiş cihazlar; uzak bağlan / tara / elle adres / test / kaydet YOK", async () => {
  await ekran();
  const m = s.metin();
  expect(m).toContain("AB12CD34");
  expect(m).toContain(t("ayarlar.eslesmisCihazlar.baslik"));
  expect(KALKAN().filter((k) => m.includes(k))).toEqual([]);
  expect(s.varMi(t("ayarlar.eslestirme.uzakBaglanEtiketi"))).toBe(false);
  expect(s.varMi(t("ayarlar.baglanti.manuelEtiketi"))).toBe(false);
});

// INC-E-36 (Y682, R4a-12 MET-2): SHP-7'den beri cihaz ekranında kartın altında YALNIZ kod + Eşleşmiş cihazlar var; açıklama yine "Aşağısı yalnız
// otomatik bağlantı olmazsa MANUEL yedektir", ipucu "aşağıdaki KİMLİĞİ paylaşın" diyordu (kimlik UX-030'dan beri "Ayrıntı" altında katlı) →
// hekim kodu "yedek" sanıp telefona söylemiyordu (LE1: aynı Wi-Fi'de de ilk bağlantıda bir kez kod gerekir). Cihaz ekranına AYRI metin.
it("INC-E-36 MET-2: cihaz ekranında açıklama kodu ilk bağlantıda GEREKLİ diye söyler ('MANUEL yedek' DEMEZ), yönerge kodu söyler; tarayıcıda otomatik bağlantı metni", async () => {
  await ekran();
  expect(s.metin()).toContain("Aynı Wi-Fi'de de ilk bağlantıda bir kez kod gerekir");
  expect(s.metin()).toContain(t("ayarlar.eslestirme.karekodYonerge"));
  expect(s.metin()).not.toContain(t("ayarlar.uzakErisim.aciklama"));
  expect(document.querySelector('[data-testid="ayar-bolumu-baglanti"]')!.textContent).not.toMatch(/MANUEL|yedek/i);
  await s.sok();
  s = new Sahne();
  mockYerel = false;
  await ekran();
  expect(s.metin()).toContain(t("ayarlar.uzakErisim.aciklama"));
  expect(s.metin()).not.toContain(t("ayarlar.eslestirme.karekodYonerge"));
});

it("KRİTİK (DA-58): cihazın KENDİ ekranında kodun karekodu çizilir ve kod değişince (telefon eşleşti — geç gelen veri) o da değişir; uzak tarayıcıda yok", async () => {
  await ekran();
  const path = () => document.querySelector('[data-testid="eslestirme-karekodu"] rnsvgpath')?.getAttribute("d") ?? null;
  const modules = (code: string) => pairingQrMatrix(code)!.flat().filter(Boolean).length;
  expect(document.querySelector('[data-testid="eslestirme-karekodu"][role="img"]')?.getAttribute("aria-label")).toBe("Eşleştirme karekodu");
  const first = path();
  expect(first?.split("M").length).toBe(modules("AB12CD34") + 1);
  mockCode = "N3W8K0DX"; // kart 5 sn'de bir yoklar, kod her eşleşmede yenilenir
  await act(async () => { await new Promise((r) => setTimeout(r, 5200)); });
  expect(s.metin()).toContain("N3W8K0DX");
  expect(path()).not.toBe(first);
  expect(path()?.split("M").length).toBe(modules("N3W8K0DX") + 1);
  await s.sok();
  s = new Sahne();
  mockYerel = false;
  await ekran();
  expect(path()).toBeNull();
}, 20000);

it("KRİTİK SHP-7: TARAYICIDAN uzaktan erişimde kod girişi + 'Cihaza Bağlan' KALIR; tarama / elle adres / test / kaydet YOK; Eşleşmiş cihazlar YOK", async () => {
  mockYerel = false;
  await ekran();
  const m = s.metin();
  expect(s.varMi(t("ayarlar.eslestirme.uzakBaglanEtiketi"))).toBe(true);
  expect(s.etiket(t("ayarlar.eslestirme.uzakBaglanEtiketi")).getAttribute("placeholder")).toBe(t("ayarlar.eslestirmeRehberi.kodOrnek")); // INC-E-19: rehberle AYNI örnek
  expect(m).toContain(t("ayarlar.eslestirme.baglan"));
  const yok = KALKAN().filter((k) => k !== t("ayarlar.eslestirme.uzakBaglanBaslik") && k !== t("ayarlar.eslestirme.baglan"));
  expect(yok.filter((k) => m.includes(k))).toEqual([]);
  expect(m).not.toContain(t("ayarlar.eslesmisCihazlar.baslik"));
});
