/**
 * @jest-environment jsdom
 */
/**
 * B5 (LİSTE-243-TAMAM §2 "Ayarlar bölümlü + Servis", istem 136 G5b grup 5 → E:G5b-5) — Ayarlar ×4,8 ekran tek uzun sayfaydı (UX1 ölçümü:
 * profil · dil · hesap · bağlantı · bakım · taşıma · saklama · geliştirici · künye alt alta). Onaylı düzen (tasarım s. 63–70, 149–150):
 * bilgisayarda bölümler sekme + SEÇİLİ tek bölüm, dil ve hakkında yanda; telefonda liste ve her bölüm kendi sayfasında. Bölümler profile göre `config/access.ts` `ayarBolumleri` (TEK KAYNAK):
 * Ev Sahibi'nde yedek / servis YOK; "Bildirimler" YER (D:G6b içeriği bağlayınca görünür); "Dil" bayrak kapalıyken yok.
 * GERÇEK: SettingsScreen, SettingsSections, access.ts, apiClient, i18n, useResponsive. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip = { isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "dr@klinik.com", profile: { first_name: "Ada" } } }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => (f: unknown) => f }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
let mockYerel = false;
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockYerel }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React from "react";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { ayarBolumleri, AYAR_BOLUMU_SIRASI } from "@/config/access";
import { serviceConfig } from "@/services/config";
import { eslesmeRehberiDinle } from "@/services/pairingState";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { Sahne } from "../../context/__tests__/operatorRig";
import { bilgisayarPenceresi, telefonPenceresi } from "./settingsRig";
import BEKLEYEN from "./__fixtures__/retentionUnapprovedWait.F235.json";

let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: true, isResearcher: false };
  mockYerel = false;
  bilgisayarPenceresi();
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/settings/retention" && (init?.method || "GET").toUpperCase() === "GET" ? BEKLEYEN.govde
      : yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-1" } : {};
    const metin = JSON.stringify(veri);
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) });
  });
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  __bayrakTestiAyarla(null);
});

async function ekran(props: React.ComponentProps<typeof SettingsScreen> = {}) {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen {...props} />);
  await s.bosalt(10);
}
const liste = () => (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
  .filter((e) => e.getAttribute("data-testid") !== "ayar-bolum-listesi")
  // INC-E-34 (3) (E-G5b-5 PUI-4): seçili durum rolün TANIDIĞI öznitelikle söylenir — sekmede `aria-selected` (`button` rolünde geçersizdir).
  .map((e) => `${e.textContent}${e.getAttribute("role") === "tab" && e.getAttribute("aria-selected") === "true" ? " ✓" : ""}`);
const yandakiler = () => (Array.from(document.querySelectorAll('[data-testid^="ayar-bolumu-"]')) as HTMLElement[]).slice(1).map((e) => e.getAttribute("data-testid"));
const bolumu = () => document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid");

describe("B5 — bölümlü Ayarlar (ekran)", () => {
  it("KRİTİK: veteriner — bölüm listesi + yalnız SEÇİLİ bölüm; açılışta 'Hesap ve klinik' (profil + hesap kartı)", async () => {
    await ekran();
    expect(liste()).toEqual(["Hesap ve klinik ✓", "Cihaz bağlantısı", "Yedek ve veri saklama", "Servis (kurulumu yapan)"]);
    expect([bolumu(), yandakiler()]).toEqual(["ayar-bolumu-hesap", ["ayar-bolumu-dil", "ayar-bolumu-hakkinda"]]);
    expect(s.metin()).toContain("Farklı Bir Profile Geçiş Yap");
    // öteki bölümlerin içeriği ÇİZİLMEZ (tek uzun sayfa değil)
    expect(s.metin()).not.toContain("AB12CD34");
    expect(s.metin()).not.toContain("Veri Saklama Süresi");
    expect(s.metin()).not.toContain("Geliştirici modülleri");
  });

  it("KRİTİK: bölüme dokununca içerik o bölüme geçer; seçili durum sekme rolünde aria-selected ile söylenir; dil ve hakkında yerinde kalır", async () => {
    await ekran();
    const ogeler = () => (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
      .filter((e) => e.getAttribute("data-testid") !== "ayar-bolum-listesi");
    expect(ogeler().map((e) => [e.getAttribute("role"), e.hasAttribute("aria-selected")])).toEqual(ogeler().map(() => ["tab", true]));
    expect(ogeler().filter((e) => e.getAttribute("aria-selected") === "true").length).toBe(1);
    await s.testIdTikla("ayar-bolum-baglanti");
    expect(bolumu()).toBe("ayar-bolumu-baglanti");
    expect(liste()).toContain("Cihaz bağlantısı ✓");
    expect(liste()).toContain("Hesap ve klinik");
    expect(s.metin()).not.toContain("Farklı Bir Profile Geçiş Yap");
    expect(yandakiler()).toEqual(["ayar-bolumu-dil", "ayar-bolumu-hakkinda"]);
    expect(s.varMi("Uzak cihaza bağlan: eşleştirme kodu veya cihaz kimliği")).toBe(true);
    await s.testIdTikla("ayar-bolum-servis");
    expect(s.metin()).toContain("Geliştirici modülleri");
    await s.testIdTikla("ayar-bolum-yedek");
    expect(s.metin()).toContain("Veri Saklama Süresi");
  });

  it("cihazın kendi ekranında bağlantı bölümünün adı 'Telefonlar' (orada telefon eşleştirilir)", async () => {
    mockYerel = true;
    await ekran();
    expect(liste()).toContain("Telefonlar");
    expect(liste()).not.toContain("Cihaz bağlantısı");
  });

  it("simgesi de adını söyler: 'Telefonlar' telefon, 'Cihaz bağlantısı' bağ çizimi", async () => {
    const telefonCizimi = () => /<\w*rect/i.test(document.querySelector(`[data-testid="ayar-bolum-baglanti"]`)?.innerHTML ?? ""); // telefonun gövdesi
    await ekran();
    expect(telefonCizimi()).toBe(false);
    await s.sok();
    s = new Sahne();
    mockYerel = true;
    await ekran();
    expect(telefonCizimi()).toBe(true);
  });

  it("derin bağlantı: `baslangicBolumu` o bölümü açar", async () => {
    await ekran({ baslangicBolumu: "yedek" });
    expect(bolumu()).toBe("ayar-bolumu-yedek");
    expect(liste()).toContain("Yedek ve veri saklama ✓");
  });

  it("KRİTİK KARŞIT: Ev Sahibi'nde yedek / servis YOK; o bölüm istenirse İLK bölüm açılır (boş içerik çizilmez)", async () => {
    mockKip = { isExpert: false, isResearcher: false };
    await ekran({ baslangicBolumu: "servis" });
    // UX-057 (E:G5b-5): ev sahibi sırası Dil · Hesabım · Hayvanlarım · (Bildirimler) · Hakkında — bağlantı da YOK
    expect(liste()).toEqual(["Hesabım ✓", "Hayvanlarım"]);
    expect([bolumu(), yandakiler()]).toEqual(["ayar-bolumu-hesap", ["ayar-bolumu-dil", "ayar-bolumu-hakkinda"]]);
    expect(s.metin()).not.toContain("Geliştirici modülleri");
  });

  it("DA-57: ev sahibinde 'Hesabım' altında 'Başka cihaza bağlan' satırı rehberi açtırır; cihazın kendi ekranında ve uzman profilde yok", async () => {
    const opened: boolean[] = [];
    const release = eslesmeRehberiDinle((changing) => opened.push(changing));
    const row = () => document.querySelector('[data-testid="baska-cihaza-baglan"]');
    mockKip = { isExpert: false, isResearcher: false };
    await ekran({ baslangicBolumu: "hesap" });
    expect(row()?.textContent).toContain("Başka cihaza bağlan");
    await s.testIdTikla("baska-cihaza-baglan");
    expect(opened).toEqual([true]);
    release();
    for (const [expert, own] of [[false, true], [true, false]] as const) {
      await s.sok();
      s = new Sahne();
      mockKip = { isExpert: expert, isResearcher: false };
      mockYerel = own;
      await ekran({ baslangicBolumu: "hesap" });
      expect([bolumu(), row()]).toEqual(["ayar-bolumu-hesap", null]);
    }
  });

  it("araştırma: 'Hesap ve kurum'; yedek / servis VAR (SG.G3)", async () => {
    mockKip = { isExpert: false, isResearcher: true };
    await ekran();
    expect(liste()).toEqual(["Hesap ve kurum ✓", "Cihaz bağlantısı", "Yedek ve veri saklama", "Servis (kurulumu yapan)"]);
  });

  it("Dil bölümü dil seçimi görünürken (Y161) vardır (bilgisayarda yanda, telefonda kendi sayfasında); bayrak KAPALIYKEN hiç yok", async () => {
    await ekran({ baslangicBolumu: "dil" });
    expect(yandakiler()).toContain("ayar-bolumu-dil");
    expect(s.metin()).toContain("Dil / Language");
    await s.sok();
    s = new Sahne();
    telefonPenceresi();
    await ekran({ baslangicBolumu: "dil" });
    expect([bolumu(), yandakiler()]).toEqual(["ayar-bolumu-dil", []]);
    bilgisayarPenceresi();
    await s.sok();
    s = new Sahne();
    __bayrakTestiAyarla(false);
    await ekran({ baslangicBolumu: "dil" });
    expect([bolumu(), yandakiler()]).toEqual(["ayar-bolumu-hesap", ["ayar-bolumu-hakkinda"]]);
  });

  it("düzen: bilgisayarda seçili bölüm listenin altında; telefonda önce yalnız liste, bölüm açılınca yalnız bölüm", async () => {
    const listeVar = () => !!document.querySelector('[data-testid="ayar-bolum-listesi"]');
    await ekran();
    expect([listeVar(), bolumu()]).toEqual([true, "ayar-bolumu-hesap"]);
    telefonPenceresi();
    await s.bosalt(5);
    expect([listeVar(), bolumu()]).toEqual([true, undefined]);
    await s.testIdTikla("ayar-bolum-yedek");
    expect([listeVar(), bolumu()]).toEqual([false, "ayar-bolumu-yedek"]);
  });
});

describe("B5 — `ayarBolumleri` (access.ts, TEK KAYNAK)", () => {
  it("sıra sabit; veteriner = araştırma; ev sahibi uzman bölümlerini görmez; profil yoksa yalnız ortak bölümler", () => {
    expect(AYAR_BOLUMU_SIRASI.uzman).toEqual(["hesap", "moduller", "ekip", "baglanti", "bildirimler", "dil", "yedek", "hakkinda", "servis"]);
    const k = { dil: false, bildirim: false };
    expect(ayarBolumleri("veterinarian", k)).toEqual(["hesap", "baglanti", "yedek", "hakkinda", "servis"]);
    expect(ayarBolumleri("researcher", k)).toEqual(ayarBolumleri("veterinarian", k));
    expect(ayarBolumleri("pet_owner", k)).toEqual(["hesap", "hayvanlarim", "hakkinda"]); // UX-057
    expect(ayarBolumleri(null, k)).toEqual(["hesap", "baglanti", "hakkinda"]);
  });

  it("YER: 'bildirimler' içerik varken bağlantıdan hemen sonra; 'dil' bayrakla", () => {
    expect(ayarBolumleri("veterinarian", { dil: true, bildirim: true })).toEqual(
      ["hesap", "baglanti", "bildirimler", "dil", "yedek", "hakkinda", "servis"]);
    expect(ayarBolumleri("pet_owner", { dil: true, bildirim: true })).toEqual(["dil", "hesap", "hayvanlarim", "bildirimler", "hakkinda"]);
    expect(ayarBolumleri(null, { dil: true, bildirim: true })).toEqual(["hesap", "baglanti", "bildirimler", "dil", "hakkinda"]);
  });

  // INC-E-35 (Y682): ev sahibinde bağlantı ("Telefonlar") YALNIZ cihazın kendi ekranında; uzman / profilsiz koşuldan bağımsız.
  it("KRİTİK INC-E-35: ev sahibi + cihaz ekranı → 'baglanti' Hayvanlarım'dan sonra; telefon / tarayıcı → yok; öteki profiller değişmez", () => {
    const k = { dil: true, bildirim: false };
    expect(ayarBolumleri("pet_owner", { ...k, cihazEkrani: true })).toEqual(["dil", "hesap", "hayvanlarim", "baglanti", "hakkinda"]);
    expect(ayarBolumleri("pet_owner", { ...k, cihazEkrani: false })).toEqual(["dil", "hesap", "hayvanlarim", "hakkinda"]);
    for (const m of ["veterinarian", "researcher", null] as const) {
      expect(ayarBolumleri(m, { ...k, cihazEkrani: false })).toEqual(ayarBolumleri(m, { ...k, cihazEkrani: true }));
      expect(ayarBolumleri(m, { ...k, cihazEkrani: false })).toContain("baglanti");
    }
  });
});
