// Author: mertaygn, cglrgrkn
/**
 * Hastalar ve Analiz Geçmişi ekranlarının rol düğmeleri (2.4.5 · Y839): yeni kayıt `patient.write`, «Tümünü sil» `record.delete`. Kilitliyken
 * ekran okunur, liste ve arama çalışır; düğme nedenini söyler ve istek göndermez. SAHTE: ağ, bağlamlar.
 */
const mockGet = jest.fn();
const mockPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }));
const mockConfirm = jest.fn(async () => false);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a), apiPost: (...a: unknown[]) => mockPost(...a), platformConfirm: () => mockConfirm(), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null, navigateTo: jest.fn(), setSelectedPatient: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
let mockMode = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
jest.mock("@/services/backendPlace", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));
let mockPhone = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockPhone ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import { give, Rights } from "@/context/__tests__/accessRig";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { PatientScreen } from "@/screens/PatientScreen";
import { setToastHandler } from "@/services/toastBridge";
import { HASTA, SAHIP, VET } from "./patientScreenRig";

const WRITE = "Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: Klinik yöneticisi, Veteriner, Araştırmacı.";
const DELETE = "Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: Klinik yöneticisi, Veteriner.";
const NEW = "Yeni Hasta Kayıt";
const toast = jest.fn();
beforeEach(() => { mockMode = VET; mockPhone = false; jest.clearAllMocks(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));
const settle = () => act(async () => {});
type Ui = ReturnType<typeof render>;
const press = async (u: Ui, label: string | RegExp) => { await act(async () => { fireEvent.press(u.getByLabelText(label)); }); await settle(); };
const patients = async (list: ReturnType<typeof HASTA>[]) => {
  mockGet.mockImplementation(async (path: string) => (path === "/patients" ? { status: "success", data: list } : null));
  const u = render(<Rights><PatientScreen /></Rights>);
  await settle();
  return u;
};
const formOpen = (u: Ui) => u.queryByTestId("hasta-tur-kedi") !== null || u.queryAllByLabelText(/^Kaydet/).length > 0;

it.each([
  ["liste doluyken üst çubukta", false, VET, [HASTA("h1", "Mia")]],
  ["telefonda üst çubukta", true, VET, [HASTA("h1", "Mia")]],
  ["liste boşken ortada", false, VET, []],
  ["ev sahibinin telefonunda altta", true, SAHIP, [HASTA("h1", "Mia", { operator_email: "a@x.com" })]],
])("KRİTİK: yeni kayıt düğmesi (%s) teknisyende form açmaz ve nedenini söyler; yetkilide açar", async (_n, phone, mode, list) => {
  mockPhone = phone as boolean; mockMode = mode as typeof VET;
  const u = await patients(list as ReturnType<typeof HASTA>[]);
  const label = u.getAllByRole("button").map((b: { props: { accessibilityLabel?: string } }) => b.props.accessibilityLabel ?? "").find((x: string) => /^Yeni .*Kay/.test(x) || x === NEW || /Ekle$/.test(x))!;
  give({ role: "technician" });
  await press(u, `${label}, kilitli`);
  expect([formOpen(u), toast.mock.calls]).toEqual([false, [[WRITE, "info"]]]);
  give({ role: "veterinarian" });
  await press(u, label);
  expect(formOpen(u)).toBe(true);
});

it("KRİTİK: «Tüm Hastaları Sil» silme rolü ister; kilitliyken onay penceresi bile açılmaz, hasta listesi okunur", async () => {
  const u = await patients([HASTA("h1", "Mia"), HASTA("h2", "Pamuk")]);
  give({ role: "researcher" });
  await press(u, i18n.t("hasta.liste.sec"));
  const all = `${i18n.t("hasta.sil.tumunuSil")} (2)`;
  await press(u, `${all}, kilitli`);
  expect([mockConfirm.mock.calls.length, toast.mock.calls]).toEqual([0, [[DELETE, "info"]]]);
  expect(u.queryAllByText("Mia").length).toBeGreaterThan(0);
  give({ role: "clinic_admin" });
  await press(u, all);
  expect(mockConfirm).toHaveBeenCalledTimes(1);
});

it("KRİTİK: analiz geçmişinde «Geçmişi sil» silme rolü ister; kayıtlar okunur", async () => {
  mockGet.mockImplementation(async (path: string, fallback: unknown) => (String(path).startsWith("/ai/log")
    ? { status: "success", data: [{ id: 7, created_at: "2026-12-21T11:53:00", mode: "veterinarian", module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: "Pamuk", operator_email: "a@x.com", input_type: "image", result_summary: "özet-7" }] } : fallback));
  const u = render(<Rights><AiHistoryScreen /></Rights>);
  await settle();
  give({ role: "technician" });
  await act(async () => { fireEvent.press(u.getByTestId("ai-secim-kipi")); });
  await act(async () => { fireEvent.press(u.getByTestId("ai-gecmisi-sil")); });
  expect([mockConfirm.mock.calls.length, toast.mock.calls]).toEqual([0, [[DELETE, "info"]]]);
  expect(u.queryAllByText("Pamuk").length).toBeGreaterThan(0);
  give(null);
  await act(async () => { fireEvent.press(u.getByTestId("ai-gecmisi-sil")); });
  expect(mockConfirm).toHaveBeenCalledTimes(1);
});
