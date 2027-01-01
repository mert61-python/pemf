// Author: mertaygn, cglrgrkn
/**
 * BG78 (Y777) — AI Pro'nun süre kutusu: olmaz süre (0, eksi, ondalık, boş, harf) SESSİZCE 20 dakikaya dönmez. Hazırlık başlamaz, öneri isteği
 * gitmez, sürüş başlamaz; neden kutunun altında yazar. Hatırlanan olmaz değer ve onay penceresindeki yeniden hesap da aynı yoldan geçer.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockStatus: Record<string, unknown> = {};
let mockSealed: Record<string, unknown> = {};
const mockPost = jest.fn(async (path: string, _body?: unknown): Promise<unknown> => {
  if (path !== "/ai/pro/propose") return { status: "success" };
  return {
    proposalId: "p-1",
    specs: { organ_id: 11, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0, model: "petri",
      target_label: "Kuyu C6", odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] }, ...mockSealed },
    meta: {},
    expiresAt: 0,
  };
});
const mockAlert = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (path: string) => (path === "/ai/hazirlik"
    ? { moduller: [{ modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] } : mockStatus)),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
const mockMemory: { current: Record<string, unknown> } = { current: {} };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ kontrolHafizasi: mockMemory }) }));
jest.mock("expo-camera", () => {
  const R = require("react");
  return { CameraView: R.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { laterPress } from "@/components/ui/__tests__/laterPress";
import { textOf } from "@/components/ui/__tests__/textOf";
import { AiProPanel } from "../AiProPanel";

const IDLE = { active: false, localized: false, model: "petri" };
const REASON = "Süre en az 1 dakika olmalı ve tam sayı yazılmalı.";
const paths = () => mockPost.mock.calls.map((c) => c[0]);
const proposed = () => mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/propose").map((c) => (c[1] as { duration_minutes: unknown }).duration_minutes);

beforeEach(() => {
  jest.useFakeTimers();
  mockStatus = { ...IDLE };
  mockSealed = { duration_minutes: 20 };
  mockMemory.current = {};
  mockPost.mockClear();
  mockAlert.mockClear();
});
afterEach(() => jest.useRealTimers());

async function panel(memory?: Record<string, unknown>) {
  if (memory) mockMemory.current = { aiPro: { hedefModeli: "petri", kosulsuz: false, frek: 100, organId: 0, duration: "20", ...memory } };
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  if (!memory) await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  return u;
}
type U = Awaited<ReturnType<typeof panel>>;
const type = (u: U, value: string) => act(async () => { fireEvent.changeText(u.getByTestId("aipro-duration"), value); });
const press = (u: U) => act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom deneyi başlat")); });
/** Hazırlıkta ayarlar değer satırı olarak durur; düğmesiyle açılır. */
const openSettings = (u: U) => act(async () => { fireEvent.press(u.getByTestId("aipro-ayarlar-degistir")); });
const localize = async () => {
  mockStatus = { ...IDLE, localized: true, hazirlikActive: true };
  for (let i = 0; i < 4; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};

it.each(["0", "-5", "0,5", "2.5", "", "abc", "20dk"])("KRİTİK: kutuda %j varken neden yazar, basınca hazırlık BAŞLAMAZ ve öneri istenmez", async (value) => {
  const u = await panel();
  expect(u.queryByText(REASON)).toBeNull();
  await type(u, value);
  expect(u.getByRole("alert")).toHaveTextContent(REASON);
  mockPost.mockClear();
  await press(u);
  await localize();
  expect(paths()).toEqual([]);
  expect(mockAlert.mock.calls).toEqual([["Geçersiz değer", `${REASON} Deney başlamadı.`]]);
});

it("KRİTİK: hatırlanan olmaz süre de 20 dakika sayılmaz", async () => {
  const u = await panel({ duration: "0,5" });
  expect(u.getByText(REASON)).toBeTruthy();
  mockPost.mockClear();
  await press(u);
  await localize();
  expect(paths()).toEqual([]);
});

it.each([["35", 35], [" 5 ", 5], ["1", 1], ["240", 240]])("KARŞIT: %j → %i dakika aynen gider (üst sınır yok)", async (value, minutes) => {
  const u = await panel();
  await type(u, value);
  expect(u.queryByText(REASON)).toBeNull();
  await press(u);
  await localize();
  expect(proposed()).toEqual([minutes]);
  expect(mockAlert).not.toHaveBeenCalled();
});

it("KRİTİK SIRA: hazırlık sürerken süre bozulursa konum bulununca öneri İSTENMEZ, şerit nedeni söyler; düzelince yeni süreyle istenir", async () => {
  const u = await panel();
  await press(u);
  await openSettings(u);
  await type(u, "0");
  expect(u.getByTestId("aipro-hazirlik-metni")).not.toHaveTextContent(REASON); // konum bulunana dek şerit yerleştirmeyi anlatır (neden kutunun altında)
  await localize();
  expect(proposed()).toEqual([]);
  expect(u.getByTestId("aipro-hazirlik-metni")).toHaveTextContent(REASON);
  await type(u, "15");
  await act(async () => { await Promise.resolve(); });
  expect(proposed()).toEqual([15]);
});

it("KRİTİK: onay penceresinde yeniden hesap — mühürde süre yoksa olmaz kutu 20'ye dönmez, neden pencerede yazar", async () => {
  mockSealed = {}; // eski sunucu süreyi mühürle döndürmez
  const u = await panel();
  await press(u);
  await openSettings(u);
  await localize();
  expect(proposed()).toEqual([20]);
  const recalc = async (dose: string) => {
    laterPress();
    fireEvent.changeText(u.getByTestId("odak-doz-girdi"), dose);
    await act(async () => { fireEvent.press(u.getByTestId("odak-yeniden-hesapla")); });
  };
  await type(u, "0,5");
  await recalc("0,55");
  expect(proposed()).toEqual([20]);
  expect(textOf(u.getByTestId("ai-onay-hata"))).toBe(REASON);
  await type(u, "30");
  await recalc("0,5");
  expect(proposed()).toEqual([20, 30]);
  expect(u.queryByTestId("ai-onay-hata")).toBeNull();
});

it("mühürdeki süre kutudan önce gelir (yeniden hesapta kutu değişse de)", async () => {
  const u = await panel();
  await press(u);
  await openSettings(u);
  await localize();
  await type(u, "45");
  fireEvent.changeText(u.getByTestId("odak-doz-girdi"), "0,55");
  await act(async () => { fireEvent.press(u.getByTestId("odak-yeniden-hesapla")); });
  expect(proposed()).toEqual([20, 20]);
});

it("seans sürerken süre kutusu yok: neden de yazılmaz", async () => {
  mockStatus = { ...IDLE, active: true, ownerClientId: "web-id", remainingSec: 60 };
  const u = await panel({ duration: "0" });
  await act(async () => { jest.advanceTimersByTime(3000); await Promise.resolve(); });
  expect(u.queryByTestId("ai-pro-suren")).not.toBeNull(); // ARA DOĞRULAMA: seans paneli çizildi
  expect(u.queryByTestId("aipro-duration")).toBeNull();
  expect(u.queryByText(REASON)).toBeNull();
});
