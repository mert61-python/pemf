/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * Göz R2-8: dar pencerede «Telefonlar» satırı kartın bağlantısını yazıyordu («Cihaz bağlı»), içeride «Eşleşmiş cihaz yok» okunuyordu. Satır artık
 * eşleşmiş cihazı sayar; sayı SONRADAN gelir ve değişir → her okumada yenilenir, bilinmiyorsa yazılmaz.
 * Göz R1-23 / R2-27: «Ünvan — Örn. Vet. Hekim» hayvan sahibine ve araştırmacıya da soruluyordu. Göz R1-29: bilgisayardaki sekmenin adı «Servis».
 * GERÇEK: SettingsScreen, apiClient, access.ts, i18n. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockMode = "pet_owner";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
const mockSession = { email: "a@b.co", profile: { first_name: "Ece", title: "Vet. Hekim", academic_title: "Dr." } };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: mockSession }) }));
const mockLive = { reconnect: jest.fn(), wsConnected: true, connectionQuality: "live", haveRealData: true, snapshot: {} };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => jest.fn(async () => true) }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
/** Gerçek sekme şeridi çizilir; verilen sekmeler de okunur. */
const mockTabs = jest.fn();
jest.mock("@/components/ui/Tabs", () => {
  const real = jest.requireActual("@/components/ui/Tabs");
  return { ...real, Tabs: (p: { items: { key: string; label: string; shortLabel?: string }[] }) => { mockTabs(p.items); return real.Tabs(p); } };
});

import React, { act } from "react";
import { LISTE_YENILEME_MS } from "@/components/domain/PairedDevicesCard";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorRig";
import { AltSayfaKabugu, bilgisayarPenceresi, telefonPenceresi } from "./settingsRig";

let s: Sahne;
let paired: unknown[] | "error" = [];
let retention: object | null = null;
/** Doluysa liste cevabı bu söz çözülene dek gelmez. */
let held: Promise<void> | null = null;
const asked = jest.fn();
beforeEach(() => {
  jest.useFakeTimers();
  mockMode = "pet_owner";
  paired = [];
  held = null;
  retention = null;
  asked.mockClear();
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string) => {
    const list = String(url).includes("/auth/eslesmis-cihazlar");
    if (list) { asked(); await held; }
    const ok = !(list && paired === "error");
    const body = JSON.stringify(list && ok ? { cihazlar: paired } : String(url).includes("/settings/retention") ? retention : {});
    return { ok, status: ok ? 200 : 500, headers: { get: () => "application/json" }, text: async () => body, json: async () => JSON.parse(body) };
  });
  s = new Sahne();
});
afterEach(async () => {
  await s.sok();
  jest.useRealTimers();
});
const open = async () => {
  await s.ciz(<AltSayfaKabugu><SettingsScreen /></AltSayfaKabugu>);
  await s.bosalt(15);
};
const wait = async () => {
  await act(async () => { jest.advanceTimersByTime(LISTE_YENILEME_MS); });
  await s.bosalt(15);
};
const row = () => Array.from(document.querySelector('[data-testid="ayar-bolum-baglanti"]')!.querySelectorAll('[dir="auto"]')).map((e) => e.textContent).join("|");
const phone = (kimlik: string) => ({ kimlik, ad: "Telefon", tarih: "2027-01-01T10:00:00" });

describe("«Telefonlar» satırı eşleşmiş cihazı sayar", () => {
  it("KRİTİK: yokken «yok» der; sonradan eşleşen ve kaldırılan cihaz ekran açıkken satıra yansır", async () => {
    telefonPenceresi();
    await open();
    expect(row()).toBe("Telefonlar|Eşleşmiş cihaz yok");
    paired = [phone("1"), phone("2")];
    await wait();
    expect(row()).toBe("Telefonlar|2 eşleşmiş cihaz");
    paired = [phone("1")];
    await wait();
    expect(row()).toBe("Telefonlar|1 eşleşmiş cihaz");
  });

  it("liste okunamazsa sayı uydurulmaz, eski sayı da kalmaz", async () => {
    telefonPenceresi();
    paired = [phone("1")];
    await open();
    paired = "error";
    await wait();
    expect(row()).toBe("Telefonlar");
  });

  it("KRİTİK SIRA: listeden çıkıldıktan sonra gelen eski cevap satıra yazılmaz; dönünce yeniden okunur", async () => {
    telefonPenceresi();
    let release!: () => void;
    held = new Promise((r) => { release = r; });
    paired = [phone("1")];
    await open();
    expect(row()).toBe("Telefonlar"); // cevap gelmedi: sayı uydurulmaz
    await s.testIdTikla("ayar-bolum-hakkinda");
    await act(async () => { release(); });
    await s.bosalt(15);
    held = new Promise(() => undefined);
    await s.testIdTikla("kabuk-geri");
    expect(row()).toBe("Telefonlar");
  });

  it("bölümün içindeyken ve ekrandan çıkınca satır için okunmaz", async () => {
    telefonPenceresi();
    await open();
    await s.testIdTikla("ayar-bolum-hakkinda");
    asked.mockClear();
    await wait();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("hesap formu profile uyar", () => {
  const labels = async (mode: string) => {
    mockMode = mode;
    bilgisayarPenceresi();
    await open();
    const shown = s.metin();
    await s.tikla("Profili düzenle");
    return { shown, title: s.varMi("Ünvan"), academic: s.varMi("Akademik Ünvan") };
  };
  it.each([
    ["veterinarian", true, false],
    ["researcher", false, true],
    ["pet_owner", false, false],
  ] as const)("KRİTİK (%s): Ünvan %s · Akademik Ünvan %s", async (mode, title, academic) => {
    const got = await labels(mode);
    expect([got.title, got.academic]).toEqual([title, academic]);
    expect(got.shown.includes("Vet. Hekim")).toBe(title);
  });

  it("ad, soyad, şehir ve ilçe kutuları da örnekli; veterinerin telefonunda örnek numara, ne işe yaradığı altında", async () => {
    await labels("pet_owner");
    const example = (name: string) => s.etiket(name).getAttribute("placeholder");
    expect(["Ad", "Soyad", "Şehir (İl)", "İlçe", "Veterinerinizin telefonu"].map(example)).toEqual(["Örn. Ayşe", "Örn. Yılmaz", "Örn. Eskişehir", "Örn. Tepebaşı", "Örn. 0222 123 45 67"]);
    expect(s.metin()).toContain("Ağrı çıkarsa «Veteriner Kliniğini Ara» düğmesi bu numarayı arar");
  });
});

it("KRİTİK (PC 20): «Yedek ve veri saklama» karar yokken de veri saklamayı anlatır; karar bekliyorsa kart gelir, bilinmiyorsa uydurulmaz", async () => {
  mockMode = "veterinarian";
  bilgisayarPenceresi();
  const shown = () => ["veri-saklama-durum", "veri-saklama"].map((id) => document.querySelectorAll(`[data-testid="${id}"]`).length);
  const seen: number[][] = [];
  const asks = "Veri saklama: 1825 günü (5 yıl) dolan kayıt olunca onayınız burada istenir.";
  const masks = "Veri saklama: verdiğiniz onayla, 1825 günden (5 yıl) eski seans kayıtlarındaki hasta ve hekim adları kendiliğinden maskelenir";
  const said: boolean[][] = [];
  for (const r of [
    null,
    { days: 1825, acknowledged: false, pending: 0 },
    { days: 1825, acknowledged: true, pending: 0 }, // GE-6: onay süresiz, artık sorulmaz
    { days: 1825, acknowledged: true, approvalStale: true, pending: 0 },
    { days: 1825, acknowledged: false, pending: 3, needsDecision: true },
  ]) {
    retention = r;
    await s.sok();
    s = new Sahne();
    await open();
    await s.testIdTikla("ayar-bolum-yedek");
    seen.push(shown());
    said.push([asks, masks].map((x) => s.metin().includes(x)));
  }
  expect(seen).toEqual([[0, 0], [1, 0], [1, 0], [1, 0], [0, 1]]);
  expect(said).toEqual([[false, false], [true, false], [false, true], [true, false], [false, false]]);
});

it("bilgisayarda sekmenin adı «Servis»: dört sekme tek satıra sığsın; kimin kullandığı telefondaki satırda yazar", async () => {
  mockMode = "veterinarian";
  bilgisayarPenceresi();
  await open();
  expect(document.querySelector('[data-testid="ayar-bolum-servis"]')!.textContent).toBe("Servis");
  // Göz R1: kaydırma çubuğu çıkınca yer daralıyor, son sekme alta düşüyordu. Sığmayınca en uzun ad kısalır, ötekiler değişmez.
  type Tab = { key: string; label: string; shortLabel?: string };
  const tabs = (mockTabs.mock.calls.map(([items]) => items) as Tab[][]).filter((items) => items.some((x) => x.key === "servis")).at(-1)!;
  expect(tabs.filter((x) => x.shortLabel).map((x) => [x.key, x.label, x.shortLabel])).toEqual([["yedek", "Yedek ve veri saklama", "Yedek"]]);
});
