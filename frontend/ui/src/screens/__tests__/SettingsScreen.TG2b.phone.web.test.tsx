/**
 * @jest-environment jsdom
 */
/**
 * Telefonda Ayarlar (tasarım s. 149–150): bölüm listesi, satırda bölümün ŞU ANKİ değeri; bölüm kendi sayfasında açılır, "←" listeye döner.
 * Değerler ekran açıldıktan sonra gelir (bildirim izni, saklama kararı, cihaz durumu) → her biri "veri geç gelir" sırasıyla sınanır.
 * GERÇEK: SettingsScreen, SettingsSections, SubPageContext, DeviceStatus, access.ts, apiClient, i18n. Sahte: fetch, bağlamlar, izin modülü.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
let mockSession: { email?: string; profile?: Record<string, string> } = {};
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));
let mockLive: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => jest.fn(async () => true) }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
const mockSaveProfile = jest.fn();
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: (...a: unknown[]) => mockSaveProfile(...a) }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => false }));
let mockVersion = "2.4.4";
jest.mock("@/services/updates", () => ({ ...jest.requireActual("@/services/updates"), appVersion: () => mockVersion }));
let mockHasNotifications = true;
const mockPermission = jest.fn();
jest.mock("@/services/noticeBridge", () => ({
  ...jest.requireActual("@/services/noticeBridge"),
  expoBildirimModulu: () => (mockHasNotifications ? {} : null),
  izinDurumu: () => mockPermission(),
}));

import React, { act } from "react";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";
import { Sahne } from "../../context/__tests__/operatorRig";
import { AltSayfaKabugu, bilgisayarPenceresi, telefonPenceresi, yanTelefonPenceresi } from "./settingsRig";
import PENDING from "./__fixtures__/retentionUnapprovedWait.F235.json";

const LIVE = { reconnect: jest.fn(), wsConnected: true, connectionQuality: "live", haveRealData: true, snapshot: { stm: "online", stmUyum: { uyumlu: true, surum: "2.7" }, system: { deviceId: "cihaz-1" } } };
const store = { setItem: async () => undefined };
let s: Sahne;
let retention: () => Promise<unknown>;
beforeEach(() => {
  mockMode = "veterinarian";
  mockSession = { email: "dr@klinik.com", profile: { full_name: "Ada Demir" } };
  mockLive = LIVE;
  mockVersion = "2.4.4";
  mockHasNotifications = true;
  mockPermission.mockReset().mockResolvedValue("reddedildi");
  retention = async () => PENDING.govde;
  telefonPenceresi();
  serviceConfig.apiBaseUrl = "http://192.168.1.20:18080";
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
    const body = JSON.stringify(String(url).includes("/settings/retention") ? await retention() : {});
    return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => body, json: async () => JSON.parse(body) };
  });
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  await act(async () => { await dilSec("tr", store); });
  __bayrakTestiAyarla(null);
});

const tree = () => <AltSayfaKabugu><SettingsScreen /></AltSayfaKabugu>;
const open = async () => {
  await s.ciz(tree());
  await s.bosalt(10);
};
const redraw = async () => {
  await s.ciz(tree());
  await s.bosalt(5);
};
const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`);
/** Satırın yazısı: "ad|değer" (değer yoksa yalnız ad). */
const row = (key: string) => Array.from(byId(`ayar-bolum-${key}`)?.querySelectorAll('[dir="auto"]') ?? []).map((e) => e.textContent).join("|");
const setVisible = (value: "visible" | "hidden") => act(async () => {
  Object.defineProperty(document, "visibilityState", { value, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
});

it("KRİTİK: her satır bölümün adını ve şu anki değerini söyler; değeri olmayan satırda yalnız ad", async () => {
  await open();
  expect(["hesap", "baglanti", "bildirimler", "yedek", "hakkinda", "servis"].map(row)).toEqual([
    "Hesap ve klinik|Ada Demir",
    "Cihaz bağlantısı|Cihaz bağlı",
    "Bildirimler|Kapalı",
    "Yedek ve veri saklama|Onayınızı bekliyor",
    "Hakkında|Uygulama sürümü: 2.4.4",
    "Servis (kurulumu yapan)",
  ]);
  expect(byId("ayar-bolumu-hesap")).toBeNull();
});

it("telefon yan çevrilince liste ikiye ayrılır (s. 162), sıra ve satırlar aynı kalır; bölüm yine kendi sayfasında açılır", async () => {
  const groups = () => Array.from(byId("ayar-bolum-listesi")!.children)
    .map((g) => Array.from(g.querySelectorAll('[data-testid^="ayar-bolum-"]')).map((e) => e.getAttribute("data-testid")));
  await open();
  const [all, ...rest] = groups();
  expect([all.length, rest]).toEqual([expect.any(Number), []]);
  yanTelefonPenceresi();
  await redraw();
  expect(groups()).toEqual([all.slice(0, Math.ceil(all.length / 2)), all.slice(Math.ceil(all.length / 2))]);
  await s.testIdTikla("ayar-bolum-hakkinda");
  expect([byId("ayar-bolum-listesi"), byId("ayar-bolumu-hakkinda")]).toEqual([null, expect.anything()]);
});

it("bilinmeyen değer uydurulmaz: ad yoksa e-posta, o da yoksa yalnız bölüm adı; sürüm bilinmiyorsa yazılmaz", async () => {
  mockSession = { email: "dr@klinik.com", profile: { first_name: "Ada", last_name: "Demir" } };
  mockVersion = "";
  await open();
  expect([row("hesap"), row("hakkinda")]).toEqual(["Hesap ve klinik|Ada Demir", "Hakkında"]);
  mockSession = { email: "dr@klinik.com" };
  await redraw();
  expect(row("hesap")).toBe("Hesap ve klinik|dr@klinik.com");
  mockSession = {};
  await redraw();
  expect(row("hesap")).toBe("Hesap ve klinik");
});

it("hesap formunda e-postanın değişmeyeceği e-postasıyla yazar; hesap e-postası bilinmiyorsa boş cümle kurulmaz", async () => {
  await open();
  await s.testIdTikla("ayar-bolum-hesap");
  await s.tikla("Profili düzenle");
  expect(s.metin()).toContain("E-posta hesap kimliğidir, değiştirilemez: dr@klinik.com");
  mockSession = {};
  await redraw();
  expect(s.metin()).not.toContain("değiştirilemez");
});

it("profil kaydedilirken düğme bunu söyler ve ikinci kez basılmaz; sonuç gelince form kapanır", async () => {
  let finish: (r: { ok: boolean }) => void = () => {};
  mockSaveProfile.mockReturnValue(new Promise((r) => { finish = r; }));
  mockSession = { email: "dr@klinik.com", profile: { first_name: "Ada", last_name: "Demir" } };
  await open();
  await s.testIdTikla("ayar-bolum-hesap");
  await s.tikla("Profili düzenle");
  await s.yaz("Şehir (İl)", "İzmir");
  await s.tikla("Kaydet");
  expect([s.varMi("Kaydet"), s.etiket("Kaydediliyor...").getAttribute("aria-disabled"), mockSaveProfile.mock.calls]).toEqual([false, "true", [[{ city: "İzmir" }]]]);
  await act(async () => { finish({ ok: true }); });
  expect([s.varMi("Kaydediliyor..."), s.varMi("Profili düzenle")]).toEqual([false, true]);
});

it("KRİTİK (geç gelen veri): saklama kararı, bildirim izni ve cihaz durumu sonradan gelince satır kendiliğinden döner", async () => {
  let giveRetention: (v: unknown) => void = () => {};
  let givePermission: (v: string) => void = () => {};
  retention = () => new Promise((r) => { giveRetention = r; });
  mockPermission.mockReturnValue(new Promise((r) => { givePermission = r; }));
  mockLive = { ...LIVE, haveRealData: false, snapshot: {} };
  await open();
  expect([row("baglanti"), row("bildirimler"), row("yedek")]).toEqual(["Cihaz bağlantısı|Cihaz durumu bekleniyor", "Bildirimler", "Yedek ve veri saklama"]);
  await act(async () => { giveRetention(PENDING.govde); givePermission("verildi"); });
  mockLive = LIVE;
  await redraw();
  expect([row("baglanti"), row("bildirimler"), row("yedek")])
    .toEqual(["Cihaz bağlantısı|Cihaz bağlı", "Bildirimler|Açık", "Yedek ve veri saklama|Onayınızı bekliyor"]);
  mockLive = { ...LIVE, connectionQuality: "offline" };
  await redraw();
  expect(row("baglanti")).toBe("Cihaz bağlantısı|Çevrimdışı");
});

it("KRİTİK (2.4.5 #1): izin hiç sorulmadıysa satır «Kapalı» değil «İzin ver» der; izin verilince «Açık» olur", async () => {
  mockPermission.mockResolvedValue("sorulmadi");
  await open();
  expect(row("bildirimler")).toBe("Bildirimler|İzin ver");
  mockPermission.mockResolvedValue("verildi");
  await setVisible("hidden");
  await setVisible("visible");
  await s.bosalt(3);
  expect(row("bildirimler")).toBe("Bildirimler|Açık");
});

it("bildirim izni telefonun kendi ayarından değişince liste yeniden okur; arkadayken ve başka bölümdeyken okumaz", async () => {
  await open();
  expect([row("bildirimler"), mockPermission.mock.calls.length]).toEqual(["Bildirimler|Kapalı", 1]);
  await setVisible("hidden");
  expect(mockPermission).toHaveBeenCalledTimes(1);
  mockPermission.mockResolvedValue("verildi");
  await setVisible("visible");
  await s.bosalt(3);
  expect([row("bildirimler"), mockPermission.mock.calls.length]).toEqual(["Bildirimler|Açık", 2]);
  await s.testIdTikla("ayar-bolum-hakkinda");
  expect(mockPermission).toHaveBeenCalledTimes(2);
});

it("yanıt beklerken ekrandan çıkılırsa geç gelen izin hiçbir şey yazmaz", async () => {
  let givePermission: (v: string) => void = () => {};
  mockPermission.mockReturnValueOnce(new Promise((r) => { givePermission = r; }));
  await open();
  await s.testIdTikla("ayar-bolum-hakkinda");
  mockPermission.mockResolvedValue("reddedildi");
  await s.testIdTikla("kabuk-geri");
  await s.bosalt(3);
  await act(async () => { givePermission("verildi"); });
  expect(row("bildirimler")).toBe("Bildirimler|Kapalı");
});

it("bildirim gösteremeyen kurulumda satır da izin sorgusu da yoktur", async () => {
  mockHasNotifications = false;
  await open();
  expect([byId("ayar-bolum-bildirimler"), mockPermission.mock.calls.length]).toEqual([null, 0]);
});

it("KRİTİK: bölüm kendi sayfasında açılır, üst çubuk adını alır, '←' listeye döndürür; başka bölümün içeriği karışmaz", async () => {
  await open();
  for (const [key, title] of [["hesap", "Hesap ve klinik"], ["yedek", "Yedek ve veri saklama"], ["hakkinda", "Hakkında"]]) {
    await s.testIdTikla(`ayar-bolum-${key}`);
    expect([byId("kabuk-geri")?.getAttribute("data-ad"), byId(`ayar-bolumu-${key}`) === null, byId("ayar-bolum-listesi")]).toEqual([title, false, null]);
    expect(document.querySelectorAll('[data-testid^="ayar-bolumu-"]').length).toBe(1);
    await s.testIdTikla("kabuk-geri");
    expect([byId("kabuk-geri"), byId("ayar-bolum-listesi") === null]).toEqual([null, false]);
  }
});

it("telefonda Hakkında kartın yazılımını ve cihaz kimliğini de yazar (s. 150); ev sahibinde yazmaz (UX-057)", async () => {
  await open();
  await s.testIdTikla("ayar-bolum-hakkinda");
  expect(byId("hakkinda-cihaz")?.textContent).toContain("2.7");
  expect(byId("hakkinda-cihaz")?.textContent).toContain("cihaz-1");
  mockLive = { ...LIVE, snapshot: { stm: "online" } };
  await redraw();
  expect(byId("hakkinda-cihaz")?.textContent?.match(/—/g)?.length).toBe(2);
  await s.testIdTikla("kabuk-geri");
  mockMode = "pet_owner";
  await redraw();
  await s.testIdTikla("ayar-bolum-hakkinda");
  expect([byId("uygulama-surumu") === null, byId("hakkinda-cihaz")]).toEqual([false, null]);
});

it("dil satırı etkin dili kendi diliyle yazar ve dil değişince döner", async () => {
  __bayrakTestiAyarla(true);
  await open();
  expect(row("dil")).toBe("Dil|Türkçe");
  await act(async () => { await dilSec("en", store); });
  await redraw();
  expect(row("dil")).toBe("Language|English");
});

it("telefon çevrilip geniş yerleşime geçince: yanda hep duran bölüm sekme olmaz, ilk sekme açılır; daralınca açık sayfa geri gelir", async () => {
  await open();
  await s.testIdTikla("ayar-bolum-hakkinda");
  bilgisayarPenceresi();
  await redraw();
  expect([byId("kabuk-geri"), byId("ayar-bolum-hakkinda"), byId("ayar-bolum-hesap")?.getAttribute("aria-selected")]).toEqual([null, null, "true"]);
  expect([byId("ayar-bolumu-hesap") === null, byId("ayar-bolumu-hakkinda") === null, byId("hakkinda-cihaz")]).toEqual([false, false, null]);
  telefonPenceresi();
  await redraw();
  expect(byId("kabuk-geri")?.getAttribute("data-ad")).toBe("Hakkında");
});

it("servis sayfasının başlığı kısadır; yedekte asıl düğme telefonda üstte, bilgisayarda sağdadır", async () => {
  await open();
  await s.testIdTikla("ayar-bolum-servis");
  expect(byId("kabuk-geri")?.getAttribute("data-ad")).toBe("Servis");
  await s.testIdTikla("kabuk-geri");
  await s.testIdTikla("ayar-bolum-yedek");
  const order = () => Array.from(document.querySelectorAll('[data-testid="veri-tasima-ac"], [data-testid="veri-tasima-disa"]')).map((e) => e.getAttribute("data-testid"));
  expect(order()).toEqual(["veri-tasima-disa", "veri-tasima-ac"]);
  bilgisayarPenceresi();
  await redraw();
  await s.testIdTikla("ayar-bolum-yedek");
  expect(order()).toEqual(["veri-tasima-ac", "veri-tasima-disa"]);
});
