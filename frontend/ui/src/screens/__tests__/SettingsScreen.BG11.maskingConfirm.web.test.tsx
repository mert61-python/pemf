/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * BG11 — geri alınamaz maskeleme / anonimleştirme TEK basışla onaylanmaz: soru penceresi (kaç kayıt + "GERİ ALINAMAZ" + İptal) açılır.
 * Eskiden ilk basış onaylıyor, öteki düğme aynı yere kayıyor, 0,8 sn sonraki ikinci basış onu da onaylıyordu (V44).
 * GERÇEK: SettingsScreen, ApprovalDialogProvider + köprü, apiClient, i18n. Sahte: fetch, bağlamlar.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
let mockArastirmaci = false;
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ setUserMode: jest.fn(), isExpert: true, isResearcher: mockArastirmaci, userMode: mockArastirmaci ? "researcher" : "veterinarian" }),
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
import i18n from "i18next";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { give, Rights } from "@/context/__tests__/accessRig";
import { serviceConfig } from "@/services/config";
import { setToastHandler } from "@/services/toastBridge";
import { Sahne } from "../../context/__tests__/operatorRig";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { bilgisayarPenceresi } from "./settingsRig";

beforeEach(bilgisayarPenceresi);

const MASKE = i18n.t("ayarlar.saklama.maskeOnayEtiketi");
const ANONIM = i18n.t("ayarlar.saklama.anonimOnayEtiketi");
let durum: Record<string, unknown>;
let gonderilen: unknown[];
let s: Sahne;
const yanit = (v: unknown) => ({ ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => JSON.stringify(v), json: async () => v });

beforeEach(() => {
  mockArastirmaci = false;
  durum = { days: 365, needsDecision: true, acknowledged: false, pending: 12, approvalStale: false, clockSuspect: null, options: [0, 365],
    anonymization: { days: 1825, acknowledged: false, pending: 3 } };
  gonderilen = [];
  serviceConfig.apiBaseUrl = "http://127.0.0.1:18080";
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).includes("/settings/retention")) return yanit({});
    if ((init?.method || "GET") !== "POST") return yanit(durum);
    const govde = JSON.parse(String(init!.body)); gonderilen.push(govde);
    if (govde.acknowledge) durum = { ...durum, acknowledged: true, pending: 0 };
    return yanit({ status: "success" });
  });
  s = new Sahne();
});
afterEach(async () => { await s.sok(); });
async function ekran() {
  await s.ciz(<ApprovalDialogProvider><SettingsScreen baslangicBolumu="yedek" /></ApprovalDialogProvider>);
  await s.bosalt(10);
}
/** Geri alınamaz işin sorusu ilk 400 ms yanıt almaz (BG92). */
const sorununOkunmasi = () => s.bekle(450);
const soru = () => document.querySelector('[data-testid="onay-penceresi-govde"]')?.textContent ?? null;

it("KRİTİK: maskeleme düğmesi SORAR (kaç kayıt + GERİ ALINAMAZ); İptal'de istek gitmez, onayda gösterilen süreyle gider", async () => {
  await ekran();
  await s.tikla(MASKE);
  expect(gonderilen).toEqual([]);
  expect(soru()).toMatch(/^12 seans kaydı 365 günlük süreyle .*GERİ ALINAMAZ/);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-vazgec");
  expect([gonderilen, soru()]).toEqual([[], null]);
  laterPress();
  await s.tikla(MASKE);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-onay");
  await s.bosalt(10);
  expect(gonderilen).toEqual([{ acknowledge: true, acknowledge_days: 365 }]);
});

it("KRİTİK: maskeleme onaylanıp kaybolunca aynı yere kayan anonimleştirme düğmesi de SORAR (ikinci basış onu onaylamaz)", async () => {
  await ekran();
  await s.tikla(MASKE);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-onay");
  await s.bosalt(10);
  expect(s.varMi(MASKE)).toBe(false);
  await s.tikla(ANONIM);
  expect(gonderilen).toEqual([{ acknowledge: true, acknowledge_days: 365 }]);
  expect(soru()).toMatch(/^3 hasta 1825 gündür .*GERİ ALINAMAZ/);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-vazgec");
  expect(gonderilen).toHaveLength(1);
  laterPress();
  await s.tikla(ANONIM);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-onay");
  await s.bosalt(10);
  expect(gonderilen[1]).toEqual({ anonymize_acknowledge: true });
});

it("araştırma profilinde soru örnekleri de sayar", async () => {
  mockArastirmaci = true;
  await ekran();
  await s.tikla(MASKE);
  expect(soru()).toMatch(/hasta ve örnek adları kalıcı olarak silinir/);
  await sorununOkunmasi();
  await s.testIdTikla("onay-penceresi-vazgec");
  await s.tikla(ANONIM);
  expect(soru()).toMatch(/^3 hasta \/ örnek kaydı 1825 gündür/);
});

it("KRİTİK (Y839): maskeleme ve anonimleştirme kayıt silmedir: silme rolü olmayanda soru bile açılmaz, neden söylenir; yetkilide sorar", async () => {
  const toast = jest.fn();
  setToastHandler(toast);
  await s.ciz(<Rights start={{ role: "technician" }}><ApprovalDialogProvider><SettingsScreen baslangicBolumu="yedek" /></ApprovalDialogProvider></Rights>);
  await s.bosalt(10);
  await s.tikla(`${MASKE}, kilitli`);
  durum = { ...durum, acknowledged: true, pending: 0 };
  expect([soru(), gonderilen, toast.mock.calls.length]).toEqual([null, [], 1]);
  expect(toast.mock.calls[0][0]).toMatch(/^Klinikteki rolünüz bu işlemi kapsamıyor/);
  await s.sok();
  s = new Sahne();
  await s.ciz(<Rights start={{ role: "technician" }}><ApprovalDialogProvider><SettingsScreen baslangicBolumu="yedek" /></ApprovalDialogProvider></Rights>);
  await s.bosalt(10);
  laterPress();
  await s.tikla(`${ANONIM}, kilitli`);
  expect([soru(), gonderilen, toast.mock.calls.length]).toEqual([null, [], 2]);
  give({ role: "clinic_admin" });
  laterPress();
  await s.tikla(ANONIM);
  expect(soru()).toMatch(/GERİ ALINAMAZ/);
  setToastHandler(null);
});
