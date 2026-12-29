// Author: mertaygn, cglrgrkn
/**
 * DS-07 (2.4.4) — indirilen PDF'in başlığına klinik / kurum adı: Geçmiş'te toplu ve tekil rapor, AI Geçmişi'nde kayıt raporu. Veterinerde
 * hesabın kliniği, araştırmada kurumu adrese eklenir; hayvan sahibinde ve adı girilmemiş hesapta adres AYNEN kalır.
 * GERÇEK: iki ekran + `reportIdentity`. SAHTE: ağ, indirme servisi, oturum, profil.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: jest.fn(async () => ({ status: "success" })),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" } }));
const mockDownload = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockDownload(...a), backendBuMakinede: () => false }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }),
}));
let mockProfile: Record<string, string> | null = null;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com", profile: mockProfile } }) }));

import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { pdfIndir } from "./historyScreenRig";

const PROFILE = { clinic_name: "Pati & Dost", institution: "Ankara Üniversitesi" };
const KURUM = { veterinarian: "kurum=Pati%20%26%20Dost", researcher: "kurum=Ankara%20%C3%9Cniversitesi" };
const session = (id: number) => ({
  id, patient_name: `Hasta-${id}`, session_status: "completed", operator_email: "v@x.com", patient_notes: "", session_date: "2026-11-01",
  treatment_mode: "Manuel", duration_minutes: 20, frequency_hz: 50,
});
const analysis = { id: 7, created_at: "2026-12-21T11:53:00", mode: "x", module_id: "landmark", module_label: "Yüz", patient_name: "Pamuk", operator_email: "v@x.com", input_type: "image", result_summary: "özet" };

beforeEach(() => {
  mockDownload.mockReset();
  mockProfile = PROFILE;
  mockApiGet.mockReset().mockImplementation(async (path: string, fallback: unknown) =>
    path.startsWith("/history/") ? [session(1), session(2)] : path.startsWith("/ai/log") ? { status: "success", data: [{ ...analysis, mode: mockMode }] } : fallback);
});
const urls = () => mockDownload.mock.calls.map(([u]) => String(u).replace("http://192.168.1.5:8000/api", ""));

async function historyUrls() {
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  await pdfIndir(u);
  await act(async () => void fireEvent.press(u.getAllByLabelText(i18n.t("seans.gecmis.pdfEtiketi"))[0]));
  return urls();
}
async function aiUrls() {
  const u = render(<AiHistoryScreen />);
  await act(async () => {});
  const ad = mockMode === "pet_owner" ? i18n.t("ai.hayvanSahibi.agriSkoru") : "Yüz"; // BG43: hayvan sahibi kaydı Kedim'deki adıyla görür
  await act(async () => void fireEvent.press(u.getByLabelText(i18n.t("ai.gecmis.kayitEtiketi", { ad, acik: "" }))));
  await act(async () => void fireEvent.press(u.getByTestId("ai-paylas-7")));
  return urls();
}

it.each(["veterinarian", "researcher"] as const)("KRİTİK (%s): Geçmiş'in toplu ve tekil PDF'i hesabın kliniğini / kurumunu taşır", async (mode) => {
  mockMode = mode;
  expect(await historyUrls()).toEqual([`/history/export_pdf?session_ids=1,2&${KURUM[mode]}`, expect.stringMatching(new RegExp(`^/history/export_pdf\\?session_ids=[12]&${KURUM[mode]}$`))]);
});

it.each(["veterinarian", "researcher"] as const)("KRİTİK (%s): AI Geçmişi'nin PDF'i hesabın kliniğini / kurumunu taşır", async (mode) => {
  mockMode = mode;
  expect(await aiUrls()).toEqual([`/ai/log/7/pdf?${KURUM[mode]}`]);
});

it("KRİTİK: hayvan sahibinde adres DEĞİŞMEZ (hesapta klinik adı kalmış olsa da)", async () => {
  mockMode = "pet_owner";
  expect(await aiUrls()).toEqual(["/ai/log/7/pdf"]);
  mockDownload.mockReset();
  expect((await historyUrls()).filter((x) => x.includes("kurum"))).toEqual([]);
});

it.each([null, { clinic_name: " " }])("klinik adı girilmemiş hesapta adres AYNEN (%o)", async (profile) => {
  mockMode = "veterinarian";
  mockProfile = profile;
  expect(await historyUrls()).toEqual(["/history/export_pdf?session_ids=1,2", expect.stringMatching(/^\/history\/export_pdf\?session_ids=[12]$/)]);
  mockDownload.mockReset();
  expect(await aiUrls()).toEqual(["/ai/log/7/pdf"]);
});

it("KRİTİK SIRA (geç gelen veri): klinik adı ekran açıldıktan SONRA gelirse sonraki indirme onu taşır", async () => {
  mockMode = "veterinarian";
  mockProfile = null;
  const u = render(<TreatmentHistoryScreen />);
  await act(async () => {});
  mockProfile = PROFILE;
  u.rerender(<TreatmentHistoryScreen />);
  await act(async () => {});
  await act(async () => void fireEvent.press(u.getAllByLabelText(i18n.t("seans.gecmis.pdfEtiketi"))[0]));
  expect(urls()).toEqual([expect.stringContaining(KURUM.veterinarian)]);
});
