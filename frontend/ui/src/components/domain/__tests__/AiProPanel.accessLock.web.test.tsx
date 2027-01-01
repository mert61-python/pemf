// Author: mertaygn, cglrgrkn
/**
 * AI Pro'da kilit yalnız YENİ başlatmayı kapatır (2.4.5 · Y839): hedefin modülü / parçası ve `aipro.start` rolü ana düğmede, kapalı hedef kendi
 * kartında yazar. Durdur ve «Hazırlığı durdur» hiçbir kilide bağlanmaz. GERÇEK: AiProPanel, hedef kartları, `useLock`. SAHTE: ağ, canlı veri.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockStatus: Record<string, unknown>;
const mockCalls: string[] = [];
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string) =>
    path === "/ai/hazirlik" ? { moduller: ["em_fantom", "em_petri", "petri_yolo"].map((modul) => ({ modul, hazir: true })) } : mockStatus),
  apiPost: jest.fn(async (path: string) => { mockCalls.push(path); return { status: "success" }; }),
  authHeaders: jest.fn(() => ({})), platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const R = jest.requireActual("react");
  return { CameraView: R.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { give, Rights } from "@/context/__tests__/accessRig";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";
import { AiProPanel } from "../AiProPanel";

const START = i18n.t("ai.pro.dugme.baslatEtiket");
const RESEARCH_START = i18n.t("ai.pro.dugme.baslatEtiketArastirma");
const PETRI_WHY = "AI Pro (petri) kliniğinizde yok. Klinik yöneticinizle görüşün.";
const ROLE_WHY = "Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: Klinik yöneticisi, Veteriner, Araştırmacı.";
const NO_PETRI = { partLocks: { aipro_petri: lockOf("part_not_licensed", "clinic_not_licensed") } };
const toast = jest.fn();
beforeEach(() => { jest.useFakeTimers(); mockStatus = { active: false, kediAiProSurusAcik: true, arastirmaAiProAcik: true, arastirmaAiProFantomAcik: true }; mockCalls.length = 0; toast.mockClear(); setToastHandler(toast); });
afterEach(() => { setToastHandler(null); jest.useRealTimers(); });

const tick = async (n = 3) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); }); };
const draw = async (props: Partial<React.ComponentProps<typeof AiProPanel>>) => {
  const u = render(<Rights><AiProPanel patientName="Mia" {...props} /></Rights>);
  await tick();
  return u;
};
const research = { secilebilirModeller: ["fantom", "petri"] as ("fantom" | "petri")[], kullaniciKipi: "researcher" as const };
const starts = () => mockCalls.filter((c) => /hazirlik\/baslat|propose|pro\/start/.test(c));

it("KRİTİK (kedi): modül sonradan kapanınca Başlat kilitlenir, istek gitmez, neden hem altında yazar hem basınca söylenir; açılınca başlatır", async () => {
  const u = await draw({});
  give({ locks: { "ai-pro-kedi": lockOf("module_not_licensed", "expired", "2026-11-30") } });
  const why = "AI Pro (kedi): kullanım süresi 30.11.2026 günü bitti. Uzatılması için klinik yöneticinizle görüşün.";
  expect(u.getByText(why)).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByLabelText(`${START}, kilitli`)); });
  expect([starts(), toast.mock.calls]).toEqual([[], [[why, "info"]]]);
  give({});
  expect(!!u.queryByText(why)).toBe(false);
  await act(async () => { fireEvent.press(u.getByLabelText(START)); });
  await tick();
  expect(starts().length).toBeGreaterThan(0);
});

it("AI Pro başlatmayan rolde Başlat kilitlidir ve hangi rollere açık olduğunu yazar", async () => {
  const u = await draw({});
  give({ role: "technician" });
  expect(u.getByLabelText(`${START}, kilitli`)).toBeTruthy();
  expect(u.getByText(ROLE_WHY)).toBeTruthy();
});

it("KRİTİK (araştırma): kapalı hedefin kartı gri + kilitli, basınca seçilmez; öteki hedef seçilir ve onun Başlat'ı kilitlenmez", async () => {
  const u = await draw(research);
  give(NO_PETRI);
  expect(!!u.queryByLabelText(`${RESEARCH_START}, kilitli`)).toBe(false); // hedef seçilmeden modül sorulmaz; nedeni "model seçin"
  const petri = u.getByLabelText(/^Petri.*, kilitli$/);
  expect([petri.props.accessibilityHint, petri.props.accessibilityState.disabled]).toEqual([PETRI_WHY, false]);
  await act(async () => { fireEvent.press(petri); });
  expect(toast.mock.calls).toEqual([[PETRI_WHY, "info"]]);
  expect(petri.props.accessibilityState.selected).toBe(false);
  await act(async () => { fireEvent.press(u.getByLabelText(/^Fantom/)); });
  expect(!!u.queryByLabelText(`${RESEARCH_START}, kilitli`)).toBe(false);
});

it("seçili hedef sonradan kapanırsa Başlat o hedefin nedenini yazar", async () => {
  const u = await draw(research);
  await act(async () => { fireEvent.press(u.getByLabelText(/^Petri/)); });
  give(NO_PETRI);
  expect(u.getByLabelText(`${RESEARCH_START}, kilitli`)).toBeTruthy();
  expect(u.getByText(PETRI_WHY)).toBeTruthy();
});

it.each<[string, Record<string, unknown>, string, string]>([
  ["süren seans", { active: true, hazirlikActive: false, model: "petri", localized: true }, "ai.pro.dugme.durdurEtiketArastirma", "/ai/pro/stop"],
  ["süren hazırlık", { active: false, hazirlikActive: true, hazirlikClientId: "web-id", model: "petri" }, "ai.pro.dugme.hazirligiDurdurEtiket", "/ai/pro/hazirlik/durdur"],
])("KRİTİK: %s kilit gelince de durdurulur; neden satırı çizilmez", async (_n, status, key, path) => {
  mockStatus = { ...mockStatus, ...status };
  const u = await draw(research);
  give({ role: "technician", locks: { "petri-fantom": lockOf("module_not_licensed", "clinic_not_licensed"), seans: lockOf("module_not_licensed", "clinic_not_licensed") } });
  const stop = u.getByLabelText((i18n.t as unknown as (k: string) => string)(key));
  await act(async () => { fireEvent.press(stop); });
  await tick(1);
  expect(mockCalls).toContain(path);
  expect(toast).not.toHaveBeenCalled();
});
