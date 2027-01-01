/**
 * @jest-environment jsdom
 */
/**
 * UX-057 (LİSTE-243-TAMAM, E:G5b-5; taslak `ux3\png\ayarlar-ideal-2` "ev sahibi cihaz görmez") — Ev Sahibi Ayarlar'ı cihaz doluydu (×4,5
 * ekran): mDNS, IP, eşleştirme kodu, "Cihaz kimliği", "Eşleşmiş cihazlar … ACİL DURDUR", "Cihaza Bağlan", "Geliştirici modülleri".
 * Kural: Dil · Hesabım · Hayvanlarım · (Bildirimler) · Hakkında; cihaz öğelerinin HİÇBİRİ yok. "Hayvanlarım" Hayvanlarım ekranına geçer.
 * Telefon eşleştirmesi kaybolmaz: kabuk bağlantı bandı → eşleştirme rehberi (AppShell — burada sınanmaz, KARŞIT notu).
 * INC-E-35 (Y682, R4a-12 MET-1 / G-1 — YÜKSEK): kural TELEFONDA ve TARAYICIDA (backend bu makinede DEĞİL) geçerli. Cihazın KENDİ ekranında
 * (YALNIZ ev sahibi kurulu bilgisayar: başlatıcı `?profiles=home`, profil geçişi installedModes ile kapalı) eşleştirme kodu ve Eşleşmiş
 * cihazlar HİÇBİR yerde yoktu → yeni telefon eşleşemez, yabancı eşleşme iptal edilemez (LE1); TE-8 bildirimi de oraya yönlendiriyor.
 * Cihaz ekranında ev sahibine "Telefonlar" bölümü: YALNIZ kod + Eşleşmiş cihazlar (Y549 (1)); uzak / ağ ayarı, cihaz kimliği, açıklama YOK.
 * GERÇEK: SettingsScreen, SettingsSections, access.ts, apiClient, i18n. Sahte: fetch, bağlamlar (gezinme casusu), backend konumu.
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
let mockYerel = true; // backend bu makinede mi (cihazın kendi ekranı) — INC-E-35 iki kolu
let mockSaglikEk: Record<string, unknown> = {}; // /health ek alanları (bulut kaydı rozeti)
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => mockYerel }));
jest.mock("expo-linear-gradient", () => {
  const R = require("react");
  const { View } = require("react-native-web");
  return { LinearGradient: ({ children, style }: { children?: unknown; style?: unknown }) => R.createElement(View, { style }, children) };
});

import React from "react";
import i18n from "i18next";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorRig";
import { bilgisayarPenceresi, tumBolumlerMetni } from "./settingsRig";

beforeEach(bilgisayarPenceresi);

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string;
let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: false, isResearcher: false };
  mockYerel = true;
  mockSaglikEk = {};
  mockGit.mockClear();
  (global as unknown as { fetch: unknown }).fetch = jest.fn((url: string) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    const veri = yol === "/health" ? { status: "ok", pairingCode: "AB12CD34", deviceId: "cihaz-kimligi-1", ...mockSaglikEk }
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
const yanda = () => Array.from(document.querySelectorAll('[data-testid^="ayar-bolumu-"]')).slice(1).map((e) => e.getAttribute("data-testid"));
const CIHAZ = () => [
  "AB12CD34", "cihaz-kimligi-1", t("ayarlar.eslestirme.baslik"), t("ayarlar.eslesmisCihazlar.baslik"), t("ayarlar.eslestirme.baglan"),
  t("ayarlar.gelistiriciModulleri.baslik"), t("ayarlar.bakim.selfTestDugme"), t("ayarlar.uzakErisim.baslik"),
];

it("KRİTİK UX-057: telefonda / tarayıcıda Ev Sahibi Ayarlar'ı Hesabım · Hayvanlarım (yanda Dil · Hakkında); HİÇBİR bölümde cihaz öğesi yok (ESP etkin)", async () => {
  mockYerel = false; // backend bu makinede DEĞİL (LAN tarayıcısı; telefon kolu SHP7 native'de)
  await ekran();
  expect(liste()).toEqual(["Hesabım", "Hayvanlarım sayfasına git"]);
  expect(yanda()).toEqual(["ayar-bolumu-dil", "ayar-bolumu-hakkinda"]);
  const m = await tumBolumlerMetni(s);
  expect(CIHAZ().filter((c) => m.includes(c))).toEqual([]);
  expect(m).toContain(t("ayarlar.hakkinda.baslik"));
});

// INC-E-35 (Y682): cihazın KENDİ ekranında ev sahibi — eşleştirme kodu + Eşleşmiş cihazlar ERİŞİLEBİLİR (bölüm kaldırılırsa KIRMIZI); başka
// hiçbir cihaz öğesi (cihaz kimliği / Ayrıntı, "Cihaza Bağlan", uzak erişim başlığı + açıklaması, bulut rozeti, geliştirici, self-test) yok.
it("KRİTİK INC-E-35: cihaz ekranında Ev Sahibi'ne 'Telefonlar' — YALNIZ eşleştirme kodu + Eşleşmiş cihazlar; öteki bölümlerde cihaz öğesi yok", async () => {
  mockSaglikEk = { cloudRegistry: "secret_mismatch" }; // bulut rozeti üretir (veterinerde görünür — aşağıdaki KARŞIT)
  await ekran();
  expect(liste()).toEqual(["Hesabım", "Telefonlar", "Hayvanlarım sayfasına git"]);
  const bolumMetni: Record<string, string> = {};
  const rozet: Record<string, boolean> = {};
  for (const id of ["ayar-bolum-hesap", "ayar-bolum-baglanti"]) { // dil ve hakkında ikisinde de yanda görünür → ikisinin metnine girer
    await s.testIdTikla(id);
    await s.bosalt(5);
    bolumMetni[id] = s.metin();
    rozet[id] = !!document.querySelector('[data-testid^="bulut-kayit-"]'); // bölüm AÇIKKEN ölçülür
  }
  expect(Object.values(rozet).some(Boolean)).toBe(false);
  const tel = bolumMetni["ayar-bolum-baglanti"];
  expect([tel.includes("AB12CD34"), tel.includes(t("ayarlar.eslesmisCihazlar.baslik"))]).toEqual([true, true]);
  const yasak = [
    "cihaz-kimligi-1", t("ayarlar.eslestirme.ayrinti"), t("ayarlar.eslestirme.baglan"), t("ayarlar.uzakErisim.baslik"),
    t("ayarlar.uzakErisim.aciklama"), t("ayarlar.gelistiriciModulleri.baslik"), t("ayarlar.bakim.selfTestDugme"),
  ];
  expect(yasak.filter((c) => tel.includes(c))).toEqual([]);
  expect(CIHAZ().filter((c) => bolumMetni["ayar-bolum-hesap"].includes(c))).toEqual([]);
});

it("KARŞIT INC-E-35: veterinerin cihaz ekranındaki 'Telefonlar' AYNEN — eşleştirme başlığı, bulut rozeti, 'Ayrıntı' (cihaz kimliği) görünür", async () => {
  mockKip = { isExpert: true, isResearcher: false };
  mockSaglikEk = { cloudRegistry: "secret_mismatch" };
  await ekran();
  await s.testIdTikla("ayar-bolum-baglanti");
  await s.bosalt(5);
  expect([
    s.metin().includes(t("ayarlar.eslestirme.baslik")), !!document.querySelector('[data-testid^="bulut-kayit-"]'),
    !!document.querySelector('[data-testid="eslestirme-ayrinti"]'), s.metin().includes("AB12CD34"),
  ]).toEqual([true, true, true, true]);
});

// INC-E-37 (4) (Y685, erken inceleme E-G5b-5b DG-4 / E5b-3 / UI-2): INC-E-35 ev sahibinde bulut rozetini (nedeni + eylemi söyleyen satır) gizledi
// ama kodun yanındaki kırmızı " (uzaktan geçersiz)" eki kaldı — ev sahibi açıklamasız bir arıza uyarısı görüp kodu bozuk sanabilirdi. Eki
// gizlemek elde kalan TEK ipucunu silerdi (doğrulayıcı); ev sahibine gerçeği söyleyen not: kod yalnız aynı Wi-Fi'de geçerli (LE1).
const KAYIT_DURUMLARI = ["secret_mismatch", "rpc_missing"] as const;
async function telefonlarMetni() {
  await ekran();
  await s.testIdTikla("ayar-bolum-baglanti");
  await s.bosalt(5);
  return s.metin();
}
it.each(KAYIT_DURUMLARI)("KRİTİK INC-E-37 (4) (%s): ev sahibinin cihaz ekranında kodun yanında 'yalnız aynı Wi-Fi'de geçerli' — açıklamasız 'uzaktan geçersiz' YOK", async (durum) => {
  mockSaglikEk = { cloudRegistry: durum };
  const m = await telefonlarMetni();
  expect([m.includes("AB12CD34"), m.includes(t("ayarlar.eslestirme.yalnizAyniAg").trim())]).toEqual([true, true]);
  expect(m).not.toContain(t("ayarlar.eslestirme.uzaktanGecersiz").trim());
  expect(t("ayarlar.eslestirme.yalnizAyniAg")).toMatch(/Wi-Fi/);
});

it("KARŞIT INC-E-37 (4): veterinerde ek AYNEN 'uzaktan geçersiz' (rozet nedeni söyler); bulut kaydı sağlamken ev sahibinde not YOK", async () => {
  mockKip = { isExpert: true, isResearcher: false };
  mockSaglikEk = { cloudRegistry: "secret_mismatch" };
  const vet = await telefonlarMetni();
  expect([vet.includes(t("ayarlar.eslestirme.uzaktanGecersiz").trim()), vet.includes(t("ayarlar.eslestirme.yalnizAyniAg").trim())]).toEqual([true, false]);
  await s.sok();
  s = new Sahne();
  mockKip = { isExpert: false, isResearcher: false };
  mockSaglikEk = { cloudRegistry: "ok" };
  const ev = await telefonlarMetni();
  expect([ev.includes("AB12CD34"), ev.includes(t("ayarlar.eslestirme.yalnizAyniAg").trim()), ev.includes(t("ayarlar.eslestirme.uzaktanGecersiz").trim())])
    .toEqual([true, false, false]);
});

// INC-E-38 (3) (Y686, R4a-13 MET-2): INC-E-35 Eşleşmiş cihazlar kartını ilk kez ev sahibine gösterdi; açıklaması profilden bağımsız klinik
// "hasta verisi" diyordu (ev sahibi arayüzü her yerde "hayvan" der — INC-E-24 sınıfı). Araştırmada da "hasta" yazmaz (sahip kararı #12).
it("KRİTİK INC-E-38 (3): Eşleşmiş cihazlar açıklaması profile göre — ev sahibinde 'hayvanlarınızın', araştırmada 'örnek'; 'hasta' YOK; veteriner AYNEN", async () => {
  const ev = await telefonlarMetni();
  expect([ev.includes(t("ayarlar.eslesmisCihazlar.aciklamaEvSahibi")), /hasta|patient/i.test(ev)]).toEqual([true, false]);
  for (const [kip, anahtar] of [
    [{ isExpert: false, isResearcher: true }, "ayarlar.eslesmisCihazlar.aciklamaArastirma"],
    [{ isExpert: true, isResearcher: false }, "ayarlar.eslesmisCihazlar.aciklama"],
  ] as const) {
    await s.sok();
    s = new Sahne();
    mockKip = { ...kip };
    const m = await telefonlarMetni();
    expect([anahtar, m.includes(t(anahtar))]).toEqual([anahtar, true]);
  }
  for (const k of ["aciklamaEvSahibi", "aciklamaArastirma"]) {
    expect([k, /hasta|patient/i.test(t(`ayarlar.eslesmisCihazlar.${k}`))]).toEqual([k, false]);
    expect(t(`ayarlar.eslesmisCihazlar.${k}`)).toMatch(/ACİL DURDUR|EMERGENCY STOP/); // güvence cümlesi korunur
  }
});

it("KRİTİK UX-057: 'Hayvanlarım' satırı Hayvanlarım ekranına geçer (Ayarlar içinde boş bölüm açmaz)", async () => {
  await ekran();
  // P3-16: başka sayfaya geçiş sekme değildir (sekme gibi durunca geri dönüş aranıyordu)
  expect([...document.querySelectorAll('[role="tab"]')].map((e) => e.getAttribute("data-testid"))).not.toContain("ayar-bolum-hayvanlarim");
  const once = document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid");
  await s.testIdTikla("ayar-bolum-hayvanlarim");
  expect(mockGit).toHaveBeenCalledWith("patients");
  expect(document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid")).toBe(once);
});

it("derin bağlantı 'hayvanlarim' istenirse Ayarlar İLK SEÇİLEBİLİR bölümü açar (boş içerik çizilmez)", async () => {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen baslangicBolumu="hayvanlarim" />);
  await s.bosalt(10);
  expect(document.querySelector('[data-testid^="ayar-bolumu-"]')?.getAttribute("data-testid")).toBe("ayar-bolumu-hesap");
  expect(mockGit).not.toHaveBeenCalled();
});

it("KARŞIT: veteriner Ayarlar'ında bağlantı bölümü ve 'Hayvanlarım' geçişi yok değişmedi — uzman sırası AYNEN", async () => {
  mockKip = { isExpert: true, isResearcher: false };
  await ekran();
  expect(liste()).toEqual(["Hesap ve klinik", "Telefonlar", "Yedek ve veri saklama", "Servis"]);
});

it("profil SEÇİLMEDEN (userMode null) bağlantı bölümü KALIR — eşleştirme profil seçiminden önce gerekebilir", async () => {
  mockKip = { isExpert: false, isResearcher: false, userMode: null };
  await ekran();
  expect(liste()).toEqual(["Hesabım", "Telefonlar"]);
});

// INC-E-34 (3) (Y679, E-G5b-5 PUI-6): UX-057'den beri ev sahibinin Ayarlar'ında cihaz bölümü yok; üst satır yine de "cihaz bağlantı ayarları"
// vaat ediyordu. Onaylı düzende (tasarım s. 63) alt başlık yok; ekranın kendisi vaat etmemeli: ev sahibinin hiçbir bölümünde geçmez.
// INC-E-37 (8) (Y685, erken inceleme E-G5b-5b UI-3): gerekçe ("ev sahibinde cihaz bölümü yok") yalnız telefon / tarayıcı kolunda doğru —
// INC-E-35'ten beri cihazın kendi ekranında ev sahibine "Telefonlar" var. İddia o kola daraltıldı (cihaz ekranı varsayılanı mockYerel = true idi).
it("KRİTİK INC-E-34 (3): telefonda / tarayıcıda ev sahibinin Ayarlar'ı cihaz bağlantısı VAAT ETMEZ; veteriner ve profilsizde bağlantı bölümü durur", async () => {
  mockYerel = false; // backend bu makinede DEĞİL — ev sahibinde bağlantı bölümü yok (UX-057)
  await ekran();
  expect(liste()).not.toContain(t("ayarlar.bolum.telefonlar")); // ARA: gerçekten cihaz bölümsüz kol
  expect(liste()).not.toContain(t("ayarlar.bolum.baglanti"));
  expect(await tumBolumlerMetni(s)).not.toMatch(/cihaz bağlantı|cihaza bağlan$/i);
  for (const kip of [{ isExpert: true, isResearcher: false }, { isExpert: false, isResearcher: false, userMode: null }]) {
    await s.sok();
    s = new Sahne();
    mockKip = kip;
    await ekran();
    expect(liste()).toContain(t("ayarlar.bolum.baglanti"));
  }
});
