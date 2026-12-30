/**
 * @jest-environment jsdom
 */
/**
 * DS-10 (2.4.4) — Ayarlar → Veri Saklama kartı: saklama süresi SABİT 5 yıldır, seçilecek bir şey yoktur. Kart yalnız bir karar beklerken
 * (`needsDecision`: maskelenecek kayıt · anonimleştirilecek hasta · okunamayan sayı · şüpheli saat) ya da onaylı anonimleştirme geri
 * alınabilsin diye çizilir; karar verilince kalkar. Eski kart süre düğmelerini her zaman gösteriyordu.
 * BG61: araştırmada kart örnekleri de söyler. Eşik gün sayısı YANITTAN gelir (D6.08), ekranda sabit yazılmaz.
 * GERÇEK: SettingsScreen, apiClient, config, katalog; GET yanıtları GERÇEK backend fikstürü (`retention*.F235 / D254 .json`). Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
const mockKip = { isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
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
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorRig";
import ANONIM from "./__fixtures__/retentionAnon.D254.json";
import BEKLEYEN from "./__fixtures__/retentionUnapprovedWait.F235.json";
import YENI from "./__fixtures__/retentionNewClinic.F235.json";
import { bilgisayarPenceresi } from "./settingsRig";

beforeEach(bilgisayarPenceresi);

const BASLIK = "Veri Saklama Süresi";
const GERI_AL = "Anonimleştirme onayını geri al";
type Govde = Record<string, unknown> & { anonymization?: Record<string, unknown> };
const kopya = (f: { govde: unknown }): Govde => JSON.parse(JSON.stringify(f.govde));

let govde: Govde;
/** Karardan sonra sunucunun döneceği yanıt (POST gelince geçerli olur). */
let sonraki: Govde | null;
let gonderilen: unknown[];
/** Sunucunun saklama yanıtını geciktirir (geç gelen veri). */
let bekle: Promise<void> | null;
let s: Sahne;

const yanit = (veri: unknown) => {
  const metin = JSON.stringify(veri);
  return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => metin, json: async () => JSON.parse(metin) };
};

beforeEach(() => {
  Object.assign(mockKip, { isExpert: true, isResearcher: false });
  sonraki = null; bekle = null; gonderilen = [];
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const yol = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/^\/api/, "").split("?")[0];
    if (yol !== "/settings/retention") return yanit({});
    if ((init?.method || "GET").toUpperCase() === "POST") {
      gonderilen.push(JSON.parse(String(init?.body)));
      if (sonraki) govde = sonraki;
      return yanit({ status: "success" });
    }
    if (bekle) await bekle;
    return yanit(govde);
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function ciz(): Promise<string> {
  serviceConfig.apiBaseUrl = "http://127.0.0.1:8000";
  await s.ciz(<ApprovalDialogProvider><SettingsScreen baslangicBolumu="yedek" /></ApprovalDialogProvider>);
  await s.bosalt(10);
  return s.metin();
}

test.each([["veteriner", true, false], ["araştırma", false, true]])("KRİTİK: bekleyen karar yokken kart çizilmez (%s)", async (_ad, isExpert, isResearcher) => {
  Object.assign(mockKip, { isExpert, isResearcher });
  govde = kopya(YENI);
  expect(govde.needsDecision).toBe(false); // GERÇEK yanıt: yeni klinikte karar yok
  const m = await ciz();
  expect(m).toContain("Yedek al / geri yükle"); // aparat: bölüm çizildi
  expect(m).not.toContain(BASLIK);
});

test("KRİTİK: maskelenecek kayıt varken kart çizilir; süre seçeneği YOK (süre sabit)", async () => {
  govde = kopya(BEKLEYEN);
  expect(govde).toMatchObject({ needsDecision: true, days: 1825, pending: 1 });
  const m = await ciz();
  expect(m).toContain(BASLIK);
  expect(m).toContain("Onaylarsanız 1825 günden eski kayıtlardaki hasta ve operatör adları kalıcı olarak maskelenir");
  expect(m).not.toMatch(/1 yıl|2 yıl|Kapalı/);
  expect(document.querySelectorAll("[aria-pressed]")).toHaveLength(0);
});

test("KRİTİK: karar verilince kart kalkar (onay gösterilen süreyle gider)", async () => {
  govde = kopya(BEKLEYEN);
  sonraki = { ...kopya(YENI), acknowledged: true };
  await ciz();
  await s.tikla("Geri dönüşsüz maskelemeyi onayla ve başlat");
  await s.bekle(450); // geri alınamaz işin sorusu ilk 400 ms yanıt almaz (BG92)
  await s.testIdTikla("onay-penceresi-onay"); // BG11: geri alınamaz iş önce sorar
  await s.bosalt(10);
  expect(gonderilen).toEqual([{ acknowledge: true, acknowledge_days: 1825 }]);
  expect(s.metin()).not.toContain(BASLIK);
});

test("GEÇ GELEN VERİ: saklama yanıtı bölüm açıldıktan sonra gelir → kart o an çizilir", async () => {
  govde = kopya(BEKLEYEN);
  let birak = () => {};
  bekle = new Promise<void>((r) => { birak = r; });
  expect(await ciz()).not.toContain(BASLIK);
  birak();
  await s.bosalt(10);
  expect(s.metin()).toContain(BASLIK);
});

test("KRİTİK: yalnız anonimleştirme beklerken maskeleme onayı SORULMAZ; eşik yanıttan yazılır", async () => {
  govde = kopya(ANONIM);
  expect(govde).toMatchObject({ needsDecision: true, pending: 0 });
  govde.anonymization!.days = 2190;
  const m = await ciz();
  expect(m).toMatch(/1 hasta 2190 gündür .*GERİ ALINAMAZ/);
  expect(m).not.toContain("1825 gün");
  expect(m).not.toContain("Maskeleme onayınızı bekliyor");
});

test("KRİTİK: karar beklemese de onaylı anonimleştirme GERİ ALINABİLİR; geri alınınca kart kalkar", async () => {
  govde = kopya(YENI);
  Object.assign(govde.anonymization!, { acknowledged: true });
  sonraki = kopya(YENI);
  const m = await ciz();
  expect(m).toMatch(/Anonimleştirme onaylı — 1825 gün \(5 yıl\)/);
  expect(m).not.toContain("Maskeleme onayınızı bekliyor");
  await s.tikla(GERI_AL);
  await s.bosalt(10);
  expect(gonderilen).toEqual([{ anonymize_revoke: true }]);
  expect(s.metin()).not.toContain(BASLIK);
});

test("KARŞIT: ev sahibinde karar beklese de kart GİZLİ kalır (KVKK)", async () => {
  Object.assign(mockKip, { isExpert: false, isResearcher: false });
  govde = kopya(BEKLEYEN);
  expect(await ciz()).not.toContain(BASLIK);
});

test("KARŞIT: anonimleştirme alanı taşımayan yanıt kartı düşürmez, ham yer tutucu bırakmaz", async () => {
  govde = kopya(BEKLEYEN);
  delete govde.anonymization;
  const m = await ciz();
  expect(m).toContain(BASLIK);
  expect(m).not.toMatch(/\{\{|undefined/);
});

describe("BG61 — araştırmada kart örnekleri de söyler; süre, onay ve geri alınamazlık AYNEN", () => {
  beforeEach(() => Object.assign(mockKip, { isExpert: false, isResearcher: true }));

  test("KRİTİK: onay bekleyen maskeleme ve anonimleştirme", async () => {
    govde = { ...kopya(BEKLEYEN), pending: 7 };
    Object.assign(govde.anonymization!, { pending: 4 });
    const m = await ciz();
    expect(m).toContain("Saklama süresi bu cihazdaki TÜM seans kayıtlarına uygulanır (klinik ve araştırma).");
    expect(m).toMatch(/onay verilmeden hiçbir seans kaydı maskelenmez\. Onaylarsanız 1825 günden eski kayıtlardaki hasta, örnek ve operatör adları/);
    expect(m).toMatch(/7 seans kaydı 1825 günlük süreyle .*GERİ ALINAMAZ: hasta ve örnek adları kalıcı olarak silinir/);
    expect(m).toMatch(/4 hasta \/ örnek kaydı 1825 gündür .*GERİ ALINAMAZ.*iletişim bilgileri, yaş ve kilo.*Onaylayana kadar hiçbir kayda dokunulmaz/);
  });

  test("onaylı anonimleştirme ve son turu", async () => {
    govde = kopya(YENI);
    Object.assign(govde.anonymization!, { acknowledged: true, lastRun: { at: "2026-12-01T10:00:00", count: 5 } });
    expect(await ciz()).toMatch(/Anonimleştirme onaylı — 1825 gün \(5 yıl\) seans yapılmayan hasta ve örnek kayıtları .* — 5 kayıt\./);
  });
});
