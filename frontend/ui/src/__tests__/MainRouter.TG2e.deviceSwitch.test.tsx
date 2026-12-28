// Author: mertaygn, cglrgrkn
/**
 * BG90 · DA-57, TG2e ekranları — telefon başka cihaza bağlanınca (ya da eşleşmesi kalkınca) Hastalar'da açık hasta ve Geçmiş'in hasta süzgeci
 * ESKİ cihazın hastasında kalmaz: hasta numaraları cihazlar arasında çakışabilir. GERÇEK: AuthGate + MainRouter, AppNavProvider, PatientScreen,
 * GecmisScreen, TreatmentHistoryScreen. SAHTE: ağ (cihaza göre yanıt), oturum, kabuk, öteki ekranlar.
 */
let mockDevice: "A" | "B" = "A";
const mockApiGet = jest.fn(async (path: string) => {
  const name = mockDevice === "A" ? "Boncuk" : "Zeytin"; // iki cihazda da numarası h1
  if (path === "/patients") return { status: "success", data: [{ id: "h1", name, species: "Kedi", weight: "4", operator_email: "a@x.com" }] };
  if (path === "/history/statistics") return { total_sessions: 1 };
  if (path.startsWith("/history/")) return [{ id: 1, patient_name: name, patient_uuid: "h1", session_date: "2026-12-26", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com" }];
  return null;
});
jest.mock("@/services/apiClient", () => ({
  apiGet: (path: string) => mockApiGet(path), apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => false), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})), setProfilBasligi: jest.fn(),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:18000/api" } }));
const mockAuth = { session: { email: "a@x.com", token: "t" }, loading: false, hesapEkleniyor: false, hesapEklemeVazgec: jest.fn() };
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth, AuthProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/context/OperatorContext", () => ({
  OperatorProvider: ({ children }: { children: unknown }) => children, useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  LiveDataProvider: ({ children }: { children: unknown }) => children, useLiveData: () => ({ snapshot: { coils: [] }, wsConnected: true, haveRealData: true }),
}));
jest.mock("@/context/EntitlementContext", () => ({ EntitlementProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/components/ui/ToastProvider", () => ({ ToastProvider: ({ children }: { children: unknown }) => children, useToast: () => ({ showToast: jest.fn() }) }));
let mockGo: (route: string) => void = () => {};
jest.mock("@/components/ui/AppShell", () => ({
  AppShell: ({ children, onRouteChange }: { children: unknown; onRouteChange: (r: string) => void }) => { mockGo = onRouteChange; return children; },
}));
// jest `import()` çalıştıramaz → tembel ekranlar eşzamanlı yüklenir (KP3-PemfApp-yonlendirici ile aynı yöntem).
jest.mock("react", () => {
  const R = jest.requireActual("react");
  const lazy = (f: () => unknown) => {
    const path = /import\(["']([^"']+)["']\)/.exec(String(f))?.[1];
    const name = /default:\s*\w+\.(\w+)/.exec(String(f))?.[1];
    return (p: object) => R.createElement(require(path!)[name!], p);
  };
  return { ...R, lazy, default: { ...R, lazy } };
});
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/EstopMandalBandi", () => ({ EstopMandalBandi: () => null }));
jest.mock("@/screens/DashboardScreen", () => ({ DashboardScreen: () => null }));
jest.mock("@/hooks/useSessionEndNotice", () => ({ useSessionEndNotice: () => {} }));
jest.mock("@/hooks/useBildirimDokunma", () => ({ useBildirimDokunma: () => {} }));
jest.mock("@/ogretici/OgreticiContext", () => ({ OgreticiProvider: ({ children }: { children: unknown }) => children }));
jest.mock("@/ogretici/OgreticiKatmani", () => ({ OgreticiKatmani: ({ children }: { children: unknown }) => children }));
jest.mock("@/ogretici/TanitimOnerisi", () => ({ TanitimOnerisi: () => null }));
jest.mock("@/components/domain/IlkGirisAdKlinik", () => ({ IlkGirisAdKlinik: () => null, adKlinikSorulsunMu: () => false, adKlinikAtlandiMi: async () => true }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));
jest.mock("@/screens/WelcomeScreen", () => ({
  WelcomeScreen: () => {
    const { Text } = require("react-native");
    const { setUserMode } = require("@/context/UserModeContext").useUserMode();
    return require("react").createElement(Text, { onPress: () => setUserMode("veterinarian") }, "Veteriner seç");
  },
}));

import React from "react";
import { act, fireEvent, render, type RenderResult } from "@testing-library/react-native";
import i18n from "i18next";
import { AuthGate } from "@/PemfApp";
import { forgetDeviceData } from "@/services/deviceData";
import { openPatient } from "../screens/__tests__/patientSheet";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const settle = () => act(async () => { await Promise.resolve(); });
const go = async (route: string) => { await act(async () => mockGo(route)); await settle(); };
const press = async (u: RenderResult, label: string) => { await act(async () => void fireEvent.press(u.getByLabelText(label))); await settle(); };
const switchDevice = async () => { mockDevice = "B"; await act(async () => forgetDeviceData()); await settle(); };
async function start() {
  const u = render(<AuthGate />);
  await settle();
  fireEvent.press(u.getByText("Veteriner seç"));
  await go("patients");
  return u;
}
beforeEach(() => { mockDevice = "A"; });

it("KRİTİK: Hastalar'da açık hastanın sayfası kapanır, liste yeni cihazdan okunur", async () => {
  const u = await start();
  await openPatient(u, "Boncuk");
  expect(u.queryByTestId("hasta-sayfasi")).not.toBeNull();
  await switchDevice();
  expect(u.queryByTestId("hasta-sayfasi")).toBeNull();
  expect([u.queryAllByText("Boncuk").length, u.queryAllByText("Zeytin").length > 0]).toEqual([0, true]);
});

it("KRİTİK: yarım düzenleme formu yeni cihazın aynı numaralı hastasına taşınmaz", async () => {
  const u = await start();
  await openPatient(u, "Boncuk");
  await press(u, T("hasta.liste.duzenleEtiketi", { name: "Boncuk" }));
  expect(u.queryByLabelText(T("hasta.form.adEtiketi"))).not.toBeNull();
  await switchDevice();
  expect(u.queryByLabelText(T("hasta.form.adEtiketi"))).toBeNull();
  expect(u.queryByText("Boncuk")).toBeNull();
});

it("KRİTİK: Geçmiş'in hasta süzgeci kalkar, seanslar yeni cihazdan okunur", async () => {
  const u = await start();
  await openPatient(u, "Boncuk");
  await act(async () => void fireEvent.press(u.getByText(T("hasta.sayfa.tumSeanslar"))));
  await go("gecmis");
  expect(u.queryByTestId("gecmis-hasta-suzgeci")).not.toBeNull();
  await switchDevice();
  expect(u.queryByTestId("gecmis-hasta-suzgeci")).toBeNull();
  expect([u.queryAllByText("Boncuk").length, u.queryAllByText("Zeytin").length > 0]).toEqual([0, true]);
});
