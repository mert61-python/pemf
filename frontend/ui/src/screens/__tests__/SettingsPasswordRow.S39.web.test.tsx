/**
 * @jest-environment jsdom
 */
/**
 * 2.4.5 #39 + Y808 · Ayarlar › Hesap'ta «Şifreyi değiştir» ve «Hesabı sil»: üç profilde de vardır, pencereyi açar; bilgiler düzenlenirken görünmez (yarım form
 * pencerenin altında kalmasın). GERÇEK: SettingsScreen, pencere, i18n. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockKip = { isExpert: false, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ setUserMode: jest.fn(), ...mockKip }) }));
// Kimliği SABİT nesne: ekran profili izler, her çizimde yeni nesne sonsuz çizim demektir (gerçek bağlam da aynı nesneyi verir).
const mockSession = { email: "sahip@ornek.com", profile: {} };
let mockAuth: { session: typeof mockSession | null; logout: () => void; hesaplar: never[] } = { session: mockSession, logout: jest.fn(), hesaplar: [] };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ reconnect: jest.fn(), wsConnected: true, snapshot: {} }) }));
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => jest.fn(async () => true) }));
jest.mock("@/services/discovery", () => ({ checkHealth: jest.fn(), discoverBackend: jest.fn() }));
jest.mock("@/services/accountSecurity", () => ({ changePassword: jest.fn(), readDeletionInfo: jest.fn(async () => ({ state: "ready", credits: 0 })) }));
jest.mock("@/services/supabaseAuth", () => ({ updateProfile: jest.fn() }));
jest.mock("@/services/pairing", () => ({ cihazaBaglan: jest.fn(), eslesmeMesaji: jest.fn() }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));

import React, { act } from "react";
import i18n from "i18next";
import { gecmisSekmeleri } from "@/config/access";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { serviceConfig } from "@/services/config";
import { Sahne } from "../../context/__tests__/operatorRig";
import { bilgisayarPenceresi, telefonPenceresi } from "./settingsRig";

const t = (k: string) => i18n.t(k as never) as unknown as string;
const el = (id: string) => document.querySelector(`[data-testid="${id}"]`);
let s: Sahne;
beforeEach(() => {
  mockKip = { isExpert: false, isResearcher: false };
  mockAuth = { ...mockAuth, session: mockSession };
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({
    ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => "{}", json: async () => ({}),
  }));
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });

async function openAccount(phone: boolean) {
  (phone ? telefonPenceresi : bilgisayarPenceresi)();
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  await s.ciz(<SettingsScreen />);
  await s.bosalt(10);
  if (el("ayar-bolum-hesap")) await s.testIdTikla("ayar-bolum-hesap");
}

it.each([
  ["ev sahibi", { isExpert: false, isResearcher: false }, false, "kabuk.menu.hayvanlarim", "hayvan kayıtları ve analizler", "Animal records and analyses"],
  ["veteriner", { isExpert: true, isResearcher: false }, false, "kabuk.menu.hastalar", "hasta kayıtları, seanslar ve analizler", "Patient records, sessions and analyses"],
  ["araştırma", { isExpert: false, isResearcher: true }, false, "kabuk.menu.ornekler", "örnek kayıtları, seanslar ve analizler", "Sample records, sessions and analyses"],
  ["veteriner, telefon", { isExpert: true, isResearcher: false }, true, "kabuk.menu.hastalar", "hasta kayıtları, seanslar ve analizler", "Patient records, sessions and analyses"],
])("%s: satır pencereyi açar, [Vazgeç] kapatır; silme penceresi kalan kayıtları profilin sözcüğü ve silindikleri iki ekranın adıyla söyler (Y856)", async (_ad, kip, phone, menu, records, recordsEn) => {
  mockKip = kip;
  await openAccount(phone);
  expect(el("sifre-penceresi")).toBeNull();
  await s.testIdTikla("ayar-sifre-degistir");
  expect(el("sifre-penceresi")!.textContent).toContain(t("hesap.sifre.digerCihazlar"));
  await s.testIdTikla("sifre-vazgec");
  expect(el("sifre-penceresi")).toBeNull();
  expect(el("hesap-sil-penceresi")).toBeNull();
  await s.testIdTikla("ayar-hesap-sil");
  expect(el("hesap-sil-penceresi")!.textContent).toContain(`Kabinin bilgisayarındaki ${records}. Silmek isterseniz önce "${t(menu)}" ve "Geçmiş" ekranlarından silin.`);
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(el("hesap-sil-penceresi")!.textContent).toContain(`${recordsEn} on the cabin's computer. To delete them, first use the "${t(menu)}" and "History" screens.`);
  await act(async () => { await i18n.changeLanguage("tr"); });
  expect(el("hesap-sil-penceresi")!.textContent).toContain("sahip@ornek.com");
  await s.testIdTikla("hesap-sil-iptal");
  expect(el("hesap-sil-penceresi")).toBeNull();
});

it("bilgiler düzenlenirken ve oturum yokken satır yok", async () => {
  await openAccount(false);
  expect(el("ayar-sifre-degistir")).not.toBeNull();
  await s.tikla(t("ayarlar.hesap.duzenleEtiketi"));
  expect(el("ayar-sifre-degistir")).toBeNull();
  expect(el("ayar-hesap-sil")).toBeNull();
  await s.sok();
  s = new Sahne();
  mockAuth = { ...mockAuth, session: null };
  await openAccount(false);
  expect(el("ayar-sifre-degistir")).toBeNull();
});

it("KRİTİK (Y856): cümle yalnız o profilin Geçmiş'inden silinebilen kayıtları sayar; seans sekmesi olmayan profilde seans demez", () => {
  const sentence = { veterinarian: "kalanKayit", researcher: "kalanKayitArastirma", pet_owner: "kalanKayitSahip" } as const;
  for (const [profile, key] of Object.entries(sentence)) {
    const tabs = gecmisSekmeleri(profile as keyof typeof sentence);
    const text = t(`hesap.sil.${key}`);
    expect([profile, /seanslar/.test(text), /analizler/.test(text)]).toEqual([profile, tabs.includes("seanslar"), tabs.includes("yapayZeka")]);
  }
});
